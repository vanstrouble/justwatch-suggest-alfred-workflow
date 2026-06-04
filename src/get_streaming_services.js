#!/usr/bin/osascript -l JavaScript

ObjC.import("Foundation");
ObjC.import("stdlib");

const JUSTWATCH_GRAPHQL_URL = "https://apis.justwatch.com/graphql";
const CACHE_EXPIRY = 3600; // 1 hour
const CURL_TIMEOUT = 8;

// ─── File I/O ────────────────────────────────────────────────────────────────

function readTextFile(filepath, fileManager) {
	if (!fileManager.fileExistsAtPath(filepath)) return null;
	const data = $.NSData.dataWithContentsOfFile(filepath);
	if (!data) return null;
	return $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
}

function writeTextFile(filepath, content) {
	$.NSString.stringWithString(content)
		.writeToFileAtomicallyEncodingError(filepath, true, $.NSUTF8StringEncoding, $());
}

// ─── API ─────────────────────────────────────────────────────────────────────

function fetchTitleOffers(nodeId, country, language) {
	const query = {
		query: `query GetTitleOffers($nodeId: ID!, $country: Country!, $language: Language!) {
			node(id: $nodeId) {
				... on MovieOrShow {
					id
					objectType
					content(country: $country, language: $language) {
						title
						fullPath
						shortDescription
						originalReleaseYear
						runtime
						genres { shortName }
						scoring {
							imdbScore
							imdbVotes
							tmdbScore
						}
						externalIds { imdbId }
					}
					offers(country: $country, platform: WEB) {
						monetizationType
						presentationType
						retailPrice(language: $language)
						package {
							clearName
							packageId
						}
					}
				}
			}
		}`,
		variables: { nodeId, country, language },
	};

	// Write body to temp file to avoid shell quoting issues with single quotes
	const tmpFile = `/tmp/jw_query_${nodeId}.json`;
	writeTextFile(tmpFile, JSON.stringify(query));

	try {
		const task = $.NSTask.alloc.init;
		task.setLaunchPath("/usr/bin/curl");
		task.setArguments([
			"-s",
			"--max-time", String(CURL_TIMEOUT),
			"-X", "POST",
			JUSTWATCH_GRAPHQL_URL,
			"-H", "Content-Type: application/json",
			"--data-binary", `@${tmpFile}`,
		]);

		const pipe = $.NSPipe.pipe;
		task.setStandardOutput(pipe);
		task.setStandardError($.NSPipe.pipe);
		task.launch;
		task.waitUntilExit;

		const data = pipe.fileHandleForReading.readDataToEndOfFile;
		if (!data || data.length === 0) return null;

		const json = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
		return JSON.parse(json);
	} catch (e) {
		return null;
	} finally {
		$.NSFileManager.defaultManager.removeItemAtPathError($(tmpFile), $());
	}
}

// ─── Offer processing ────────────────────────────────────────────────────────

const TYPE_PRIORITY = { FLATRATE: 0, FREE: 1, ADS: 2, RENT: 3, BUY: 4 };

const TYPE_LABELS = {
	FLATRATE: "📺 Streaming",
	FREE:     "🆓 Free",
	ADS:      "📢 Free with ads",
	RENT:     "💵 Rent",
	BUY:      "🛒 Buy",
};

// Known JustWatch packageId → direct base URL for deep links
const PACKAGE_URLS = {
	nfx:  "https://www.netflix.com",
	hbo:  "https://www.max.com",
	dnp:  "https://www.disneyplus.com",
	prv:  "https://www.primevideo.com",
	atp:  "https://tv.apple.com",
	mbi:  "https://www.mubi.com",
	pay:  "https://www.paramount.com",
};

function getServiceUrl(offer, jwFullPath, country) {
	const base = PACKAGE_URLS[offer.package.packageId];
	if (base) return base;
	// Fallback: JustWatch page for this title
	return `https://www.justwatch.com/${country.toLowerCase()}${jwFullPath}`;
}

function deduplicateOffers(offers) {
	const seen = new Map();
	for (const offer of offers) {
		const name = offer.package.clearName;
		// Key on packageId — avoids collisions like "Apple TV" vs "Apple TV+"
		const key = offer.package.packageId;
		if (!seen.has(key)) {
			seen.set(key, offer);
		} else {
			const existing = seen.get(key);
			const incumbent = existing.package.clearName.toLowerCase();
			// Prefer ad-free tier; then prefer offer that has a price
			const isAdFree = !name.toLowerCase().includes("ads");
			const existingAdFree = !incumbent.includes("ads");
			if ((isAdFree && !existingAdFree) || (!existing.retailPrice && offer.retailPrice)) {
				seen.set(key, offer);
			}
		}
	}
	return Array.from(seen.values()).sort((a, b) =>
		a.package.clearName.localeCompare(b.package.clearName, "es")
	);
}

function groupOffers(offers) {
	const groups = {};
	for (const offer of offers) {
		const type = offer.monetizationType;
		(groups[type] ??= []).push(offer);
	}
	return groups;
}

// ─── Markdown generation ─────────────────────────────────────────────────────

const COL = 32; // left-column width for padEnd alignment inside code blocks

function pad(label, value) {
	return `${label.padEnd(COL)}${value}`;
}

function formatRuntime(minutes) {
	if (!minutes) return null;
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function buildHeader(content, objectType) {
	const year  = content.originalReleaseYear || "";
	const rt    = formatRuntime(content.runtime);
	const type  = objectType === "MOVIE" ? "🎬 Movie" : "📺 Show";
	const genres = (content.genres || []).map(g => g.shortName).join(", ");

	const meta = [type, year, rt, genres].filter(Boolean).join("  ·  ");

	const s = content.scoring || {};
	const scores = [];
	if (s.imdbScore) {
		const votes = s.imdbVotes ? ` (${Number(s.imdbVotes).toLocaleString()} votes)` : "";
		scores.push(`⭐ IMDb ${s.imdbScore}${votes}`);
	}
	if (s.tmdbScore) scores.push(`🎬 TMDB ${s.tmdbScore}`);

	const imdbId = content.externalIds?.imdbId;
	const imdbLink = imdbId
		? `[IMDb](https://www.imdb.com/title/${imdbId}/) · `
		: "";
	const jwLink = `[JustWatch](https://www.justwatch.com${content.fullPath})`;
	const links = `${imdbLink}${jwLink}`;

	let md = `# ${content.title}\n\n`;
	md += `${meta}\n\n`;
	if (scores.length) md += `${scores.join("   ·   ")}\n\n`;
	if (content.shortDescription) md += `${content.shortDescription}\n\n`;
	md += `${links}\n\n`;
	md += `---\n\n`;
	return md;
}

function buildOffers(offers, fullPath, country) {
	if (!offers.length) return "*Not available on any streaming service.*\n";

	const groups = groupOffers(offers);
	const sortedTypes = Object.keys(groups).sort(
		(a, b) => (TYPE_PRIORITY[a] ?? 99) - (TYPE_PRIORITY[b] ?? 99)
	);

	let md = "";
	for (const type of sortedTypes) {
		const label = TYPE_LABELS[type] || type;
		md += `### ${label}\n\n\`\`\`\n`;

		const unique = deduplicateOffers(groups[type]);
		for (const offer of unique) {
			const name  = offer.package.clearName;
			const price = offer.retailPrice || (type === "FLATRATE" ? "Subscription" : "—");
			const is4K  = offer.presentationType === "_4K" ? " [4K]" : "";
			md += pad(`${name}${is4K}`, price) + "\n";
		}

		md += "```\n\n";
	}
	return md;
}

function generateMarkdown(node) {
	const header = buildHeader(node.content, node.objectType);
	const offers = buildOffers(node.offers || [], node.content.fullPath, "mx");
	return header + offers;
}

// ─── Cache helpers ────────────────────────────────────────────────────────────

function loadCache(cacheFile) {
	const data = readTextFile(cacheFile, $.NSFileManager.defaultManager);
	if (!data) return {};
	try { return JSON.parse(data); } catch { return {}; }
}

function saveCache(cacheFile, cache) {
	// Keep last 20 entries
	const entries = Object.entries(cache)
		.sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0))
		.slice(0, 20);
	writeTextFile(cacheFile, JSON.stringify(Object.fromEntries(entries)));
}

function relativeTime(seconds) {
	const minutes = Math.floor(seconds / 60);
	if (minutes < 1)  return "Just now";
	if (minutes === 1) return "1 minute ago";
	if (minutes < 60) return `${minutes} minutes ago`;
	const hours = Math.floor(minutes / 60);
	if (hours === 1)  return "1 hour ago";
	return `${hours} hours ago`;
}

function formatFooter(timeText) {
	return `Last updated: ${timeText}`;
	// return `Last updated: ${timeText}   ⌥ Update Now   ·   ⌘ Open in Browser`;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

function run(argv) {
	const nodeId = argv[0]?.trim() || "";
	if (!nodeId) return JSON.stringify({ response: "# Error\n\nNo title ID provided." });

	const env      = $.NSProcessInfo.processInfo.environment;
	const country  = ObjC.unwrap(env.objectForKey("default_country"));
	const language = ObjC.unwrap(env.objectForKey("default_language"));

	const cacheDir = ObjC.unwrap(env.objectForKey("alfred_workflow_cache")) || "/tmp/alfred-justwatch-cache";
	$.NSFileManager.defaultManager
		.createDirectoryAtPathWithIntermediateDirectoriesAttributesError($(cacheDir), true, $(), $());

	const cacheFile  = `${cacheDir}/offers_cache.json`;
	const now        = Math.floor(Date.now() / 1000);
	const cache      = loadCache(cacheFile);
	const cached     = cache[nodeId];

	// Return cached markdown if still fresh
	if (cached?.timestamp && (now - cached.timestamp) < CACHE_EXPIRY) {
		return JSON.stringify({
			response: cached.markdown,
			footer:   formatFooter(relativeTime(now - cached.timestamp)),
		});
	}

	// Fetch fresh data
	const response = fetchTitleOffers(nodeId, country, language);

	if (!response?.data?.node) {
		// Stale cache is better than an error
		if (cached?.markdown) {
			return JSON.stringify({
				response: cached.markdown,
				footer:   formatFooter(relativeTime(now - cached.timestamp) + " (offline)"),
			});
		}
		return JSON.stringify({ response: "# Error\n\nNo information found for this title." });
	}

	const markdown = generateMarkdown(response.data.node);

	cache[nodeId] = { markdown, timestamp: now };
	saveCache(cacheFile, cache);

	return JSON.stringify({
		response: markdown,
		footer:   formatFooter("Just now"),
	});
}
