#!/usr/bin/env python3
"""Import a local GeoNames cities500.txt file without storing the dataset in Git."""

import argparse
import csv
import json
from pathlib import Path
import shutil
import subprocess
import tempfile


def database_url() -> str:
    for line in Path("server/.env").read_text().splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].split("?", 1)[0]
    raise RuntimeError("DATABASE_URL is missing from server/.env")


def psql_binary() -> str:
    found = shutil.which("psql") or "/Applications/Postgres.app/Contents/Versions/latest/bin/psql"
    if not Path(found).exists():
        raise RuntimeError("psql is required to import the dataset")
    return found


def country_names() -> dict[str, str]:
    script = "const d=new Intl.DisplayNames(['en'],{type:'region'});console.log(JSON.stringify(Object.fromEntries(Array.from({length:26*26},(_,i)=>String.fromCharCode(65+Math.floor(i/26),65+i%26)).map(c=>[c,d.of(c)]))))"
    return json.loads(subprocess.check_output(["node", "-e", script], text=True))


def record(key: str, geoname_id: str | None, kind: str, name: str, ascii_name: str | None,
           aliases: str, country: str, admin1: str | None, admin2: str | None,
           population: int, latitude: str | None, longitude: str | None,
           source: str) -> list[object]:
    search_text = " ".join(part for part in [name, ascii_name, aliases] if part)
    return [key, geoname_id, kind, name, ascii_name, aliases or " ", search_text,
            country, admin1, admin2, population, latitude, longitude, source]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="Path to the local GeoNames cities500.txt")
    args = parser.parse_args()
    if not args.dataset.is_file():
        parser.error("Dataset file does not exist")
    names = country_names()
    countries: set[str] = set()
    regions: set[tuple[str, str]] = set()
    seen: set[str] = set()
    counts = {"city": 0, "region": 0, "country": 0, "skipped": 0}
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="", suffix=".tsv", delete=False) as staging:
        staging_path = Path(staging.name)
        writer = csv.writer(staging, delimiter="\t", lineterminator="\n")
        with args.dataset.open(encoding="utf-8") as source:
            for line in source:
                row = line.rstrip("\n").split("\t")
                if len(row) != 19 or row[6] != "P" or not row[7].startswith("PPL") or not row[0].isdigit() or not row[8]:
                    counts["skipped"] += 1
                    continue
                key = "geo:" + row[0]
                if key in seen:
                    counts["skipped"] += 1
                    continue
                seen.add(key)
                country, admin1 = row[8].upper(), row[10]
                countries.add(country)
                if admin1:
                    regions.add((country, admin1))
                aliases = row[3]
                if row[1].casefold() == "bengaluru" or "bangalore" in aliases.casefold().split(","):
                    aliases += ",Bangalore,Bengaluru"
                writer.writerow(record(key, row[0], "city", row[1], row[2] or None, aliases,
                                       country, admin1 or None, row[11] or None, int(row[14] or 0),
                                       row[4] or None, row[5] or None, "cities500"))
                counts["city"] += 1
        for country in sorted(countries):
            name = names.get(country) or country
            writer.writerow(record("country:" + country, None, "country", name, None, country,
                                   country, None, None, 0, None, None, "derived-code"))
            counts["country"] += 1
        for country, admin1 in sorted(regions):
            # cities500 contains administrative codes, but not the official region names.
            writer.writerow(record(f"region:{country}.{admin1}", None, "region", admin1, None,
                                   f"{admin1} {names.get(country) or country}", country, admin1,
                                   None, 0, None, None, "derived-code"))
            counts["region"] += 1

    columns = '"key","geonameId","kind","name","asciiName","alternateNames","searchText","countryCode","admin1Code","admin2Code","population","latitude","longitude","source"'
    sql = f'''CREATE TEMP TABLE import_locations (LIKE "GeoLocation" INCLUDING DEFAULTS);
\\copy import_locations ({columns}) FROM '{staging_path}' WITH (FORMAT csv, DELIMITER E'\\t', NULL '');
INSERT INTO "GeoLocation" ({columns}) SELECT {columns} FROM import_locations
ON CONFLICT ("key") DO UPDATE SET
  "name"=EXCLUDED."name", "asciiName"=EXCLUDED."asciiName",
  "alternateNames"=EXCLUDED."alternateNames", "searchText"=EXCLUDED."searchText",
  "countryCode"=EXCLUDED."countryCode", "admin1Code"=EXCLUDED."admin1Code",
  "admin2Code"=EXCLUDED."admin2Code", "population"=EXCLUDED."population",
  "latitude"=EXCLUDED."latitude", "longitude"=EXCLUDED."longitude",
  "source"=EXCLUDED."source";
'''
    try:
        subprocess.run([psql_binary(), "-X", "-v", "ON_ERROR_STOP=1", database_url()],
                       input=sql, text=True, check=True, stdout=subprocess.DEVNULL)
    finally:
        staging_path.unlink(missing_ok=True)
    print(json.dumps(counts))


if __name__ == "__main__":
    main()
