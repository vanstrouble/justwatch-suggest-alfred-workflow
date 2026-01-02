# <img src="img/jw-icon.png" alt="JustWatch Suggest Alfred Workflow Icon" width="45" align="center"/> JustWatch Suggest | Alfred Workflow

Get instant search suggestions from JustWatch as you type in Alfred. Fast, real-time autocomplete for movies and TV shows with poster previews, streaming availability, and Quick Look support.

Find where to watch your favorite content across streaming platforms with a single search.

## Download

- Available on the Alfred Gallery. [Get it here](https://alfred.app/workflows/vanstrouble/justwatch-suggest/).
- You can download it directly [from GitHub here](https://github.com/vanstrouble/justwatch-suggest-alfred-workflow/releases).

## Usage

Type your search query in Alfred using your configured keyword (default: `jw` or your preferred trigger).

- **Keyword:** `[your-keyword] [search query]`
- **Action:** Press `Enter` to open JustWatch page in your browser
- **Quick Look:** Press `⇧` (Shift) or `⌘Y` to preview the JustWatch page
- **View Streaming Services:** Hold `⌘` (Command) and press `Enter` to see where to watch
- **Search on IMDb:** Hold `⌥` (Option/Alt) and press `Enter` to search the title on IMDb

<img src="img/jw.png" alt="JustWatch Alfred Workflow Suggestion lists Batman titles" width="530"/>

<img src="img/just-batman-wtw.png" alt="JustWatch Alfred Workflow Suggestion showing where to watch The Batman" width="530"/>


#### Examples:

| Query Input          | Result                                          |
|----------------------|-------------------------------------------------|
| `inception`          | Shows: Inception (2010), related titles         |
| `breaking bad`       | Shows: Breaking Bad (TV Series), related content |
| `the godfather`      | Shows: The Godfather trilogy, related movies    |

## Configuration

Configure your region and language preferences in Alfred's workflow configuration to get accurate streaming availability for your location.

### Country Codes

Select your country using the appropriate two-letter code:

| Code | Country |
|------|---------|
| `US` | United States |
| `MX` | Mexico |
| `GB` | United Kingdom |
| `CA` | Canada |
| `ES` | Spain |
| `JP` | Japan |
| `KR` | Korean |

**Official Documentation:** For the most up-to-date list of supported countries, visit [JustWatch Available Countries](https://apis.justwatch.com/docs/api/#:~:text=Locales).

### Language Codes

Select your preferred language for titles and content:

| Code | Language |
|------|----------|
| `en` | English |
| `es` | Spanish (Español) |
| `de` | German (Deutsch) |
| `ja` | Japanese (日本語) |
| `ko` | Korean (한국어) |

> **Note:** Spanish (`es`) adapts automatically based on your selected country. For example, `MX` + `es` shows Latin American Spanish titles, while `ES` + `es` shows European Spanish titles.

### Results Limit

You can configure the maximum number of results displayed per search (default: 10, maximum: 18).
