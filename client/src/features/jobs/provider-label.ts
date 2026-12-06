const providerNames: Record<string, string> = {
  "serpapi-google-jobs": "Google Jobs",
  "adzuna": "Adzuna",
  "apify-linkedin": "LinkedIn via Apify",
  "company-board": "Company boards",
};

export function providerLabel(provider: string): string {
  if (providerNames[provider]) return providerNames[provider];
  const [platform, board] = provider.split(":");
  if (board && ["greenhouse", "lever", "ashby"].includes(platform)) return `${platform[0].toUpperCase()}${platform.slice(1)} · ${board}`;
  return provider.replaceAll("-", " ");
}
