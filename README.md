# <img src="img/jw-icon.png" alt="JustWatch Suggest Alfred Workflow Icon" width="45" align="center"/> JustWatch Suggest | Alfred Workflow

Get instant search suggestions from JustWatch as you type in Alfred. Fast, real-time autocomplete for movies and TV shows with poster previews, streaming availability, and Quick Look support.

Find where to watch your favorite content across streaming platforms with a single search.

## Download

- You can download it directly from GitHub [here](https://github.com/vanstrouble/justwatch-suggest-alfred-workflow/releases).

## Usage

Type your search query in Alfred using your configured keyword (default: `jw` or your preferred trigger).

- **Keyword:** `[your-keyword] [search query]`
- **Action:** Press `Enter` to open JustWatch page in your browser
- **Quick Look:** Press `⇧` (Shift) or `⌘Y` to preview the JustWatch page
- **View Streaming Services:** Hold `⌘` (Command) and press `Enter` to see where to watch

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

| Region | Countries |
|--------|-----------|
| **Americas** | `AR` Argentina, `BR` Brazil, `CA` Canada, `CL` Chile, `CO` Colombia, `MX` Mexico, `US` United States |
| **Europe** | `AT` Austria, `BE` Belgium, `CH` Switzerland, `CZ` Czech Republic, `DE` Germany, `DK` Denmark, `ES` Spain, `FI` Finland, `FR` France, `GB` United Kingdom, `GR` Greece, `HU` Hungary, `IE` Ireland, `IT` Italy, `NL` Netherlands, `NO` Norway, `PL` Poland, `PT` Portugal, `RO` Romania, `RU` Russia, `SE` Sweden, `TR` Turkey |
| **Asia-Pacific** | `AU` Australia, `HK` Hong Kong, `ID` Indonesia, `IN` India, `JP` Japan, `KR` South Korea, `MY` Malaysia, `NZ` New Zealand, `PH` Philippines, `SG` Singapore, `TH` Thailand, `TW` Taiwan, `VN` Vietnam |
| **Middle East & Africa** | `AE` United Arab Emirates, `EG` Egypt, `IL` Israel, `SA` Saudi Arabia, `ZA` South Africa |

### Language Codes

Select your preferred language for titles and content:

| Code | Language |
|------|----------|
| `en` | English |
| `es` | Spanish (Español) |
| `de` | German (Deutsch) |
| `fr` | French (Français) |
| `it` | Italian (Italiano) |
| `pt` | Portuguese (Português) |
| `ja` | Japanese (日本語) |
| `ko` | Korean (한국어) |
| `zh` | Chinese (中文) |
| `ru` | Russian (Русский) |
| `ar` | Arabic (العربية) |
| `nl` | Dutch (Nederlands) |
| `pl` | Polish (Polski) |
| `tr` | Turkish (Türkçe) |
| `sv` | Swedish (Svenska) |
| `da` | Danish (Dansk) |
| `fi` | Finnish (Suomi) |
| `no` | Norwegian (Norsk) |

### Results Limit

You can configure the maximum number of results displayed per search (default: 10, maximum: 18).
