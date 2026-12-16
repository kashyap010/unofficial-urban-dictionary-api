# Unofficial Urban Dictionary API

This is the repository for the Unofficial Urban Dictionary API, a RESTful API that provides access to Urban Dictionary's word definitions and related data. Data scraped from the [OG](https://www.urbandictionary.com/define.php?term=OG) [Urban Dictionary](https://www.urbandictionary.com) 

## Usage

To use the Unofficial Urban Dictionary API, send HTTP GET requests to the appropriate endpoints with the necessary query parameters to retrieve the desired information. The API supports the following endpoints:

- `/api/search`: Search for a given word on Urban Dictionary.
- `/api/random`: Get a random word from Urban Dictionary.
- `/api/browse`: Browse Urban Dictionary by `character` (A-Z, case-insensitive, or `*`) or by `tag` (a topic such as `Animals` or `Bodily Functions`, case-insensitive; the Urban Dictionary slug also works). Use one of the two, not both.
- `/api/author`: Get definitions for a particular author.
- `/api/date`: **Archived.** Urban Dictionary removed browsing by date, so this returns `410 Gone` (as does `/api/browse?character=new`). The code is kept behind `UD_DATE_PAGES_AVAILABLE` in `src/config.js` and can be re-enabled if Urban Dictionary brings the feature back.

Every definition returned by `/api/search`, `/api/random` and `/api/author` looks like:

```json
{
  "defid": "17115763",
  "word": "Rizz",
  "meaning": "...",
  "example": "...",
  "contributor": "bro got no rizz",
  "date": "March 31, 2022",
  "thumbs_up": 19012,
  "thumbs_down": 3161
}
```

`thumbs_up` / `thumbs_down` are `null` if Urban Dictionary's vote counts could not be fetched; the definitions are still returned.

You can find more details and examples in the [API documentation](https://unofficialurbandictionaryapi.com/).

## Getting Started

To run the Unofficial Urban Dictionary API locally or make modifications to the codebase, follow these steps:

1. Clone the repository:

   ```bash 
   git clone https://github.com/kashyap010/unofficial-urban-dictionary-api
   ```
   
2. Install the dependencies:

   ```bash 
   npm install
   ```
   
3. Start the server:

   ```bash 
   npm start
   ```
   
## Caching & rate limits

- **Cache:** parsed Urban Dictionary pages are cached in memory (LRU, capped at ~50 MB), keyed by the Urban Dictionary URL. TTLs: definition pages 12 h, browse pages 24 h, not-found results 1 h, vote counts 30 min (per definition). `/api/random` is never cached. If Urban Dictionary fails (timeout, 5xx, 429, 403) an expired entry (kept up to 7 days) is served with `"stale": true`; with nothing cached the API returns `503`.
- **Rate limit:** 60 requests/min per IP on `/api/*` (`/health`, the docs site and static files are exempt). Over the limit returns `429` with `Retry-After`. Standard `RateLimit` / `RateLimit-Policy` headers (draft-7) are sent. `multiPage` may span at most 10 pages.
- **Upstream cap:** at most 4 concurrent requests to Urban Dictionary; more than 100 waiting requests fail fast with `503`. Concurrent requests for the same page share one fetch.
- **Response headers:** `X-Cache: HIT | MISS | STALE` (HIT only if every page came from cache). `Cache-Control: public, max-age=300` on 200 and not-found 404 responses; `no-store` on `/api/random`, stale responses and all errors.

| Env var | Default | Meaning |
| --- | --- | --- |
| `RATE_LIMIT_PER_MIN` | `60` | Requests per minute per IP on `/api/*` |
| `UD_MAX_CONCURRENCY` | `4` | Max concurrent requests to Urban Dictionary |

Load test (localhost only unless `--i-know`): `npm run load-test -- http://localhost:8080 [--concurrency 10] [--duration 20] [--uncached 30]`. Set a high `RATE_LIMIT_PER_MIN` on the server first.

## Tests

- `npm test`: offline unit tests (`node:test`) against saved Urban Dictionary pages in `test/fixtures/`.
- `npm run check:live`: hits the real Urban Dictionary through the scraper and prints a pass/fail table. Run it to detect markup changes; exits non-zero on any failure.

## Environment variables

- `PORT`: port the server listens on (default `8080`).
- `GA_MEASUREMENT_ID`: optional Google Analytics measurement ID (e.g. `G-XXXXXXXXXX`). If unset, no analytics tag is added to the page. Only the hosted site sets this.

## Contributing

Contributions to the Unofficial Urban Dictionary API are welcome! If you find any bugs, have suggestions for improvements, or want to add new features, **please submit a pull request**.

## License

The Unofficial Urban Dictionary API is licensed under the [MIT License](https://opensource.org/licenses/MIT). Feel free to use, modify, and distribute the code as per the terms of the license.

## Contact

If you have any questions or need further assistance, you can reach out to the project maintainer at kashyapshirodkar@gmail.com. 
