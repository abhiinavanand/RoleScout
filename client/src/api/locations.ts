import { apiRequest } from "./client";

export type LocationSuggestion = {
  id: number;
  name: string;
  region: string | null;
  country: string;
  countryCode: string;
  regionCode: string | null;
  kind: "city" | "region" | "country";
  canonicalName: string;
};

export const searchLocations = (query: string) => apiRequest<{ locations: LocationSuggestion[]; configured: boolean }>(`/locations?q=${encodeURIComponent(query)}`);
