#!/usr/bin/osascript -l JavaScript

ObjC.import("Foundation");
ObjC.import("stdlib");

const ICON = "icon.png";
const JUSTWATCH_GRAPHQL_URL = "https://apis.justwatch.com/graphql";
const SEARCH_CACHE_TTL = 300;
const MAX_CACHE_ENTRIES = 20;
const IMAGE_CACHE_LIMIT = 200;
const SHOW_POSTER = (() => {
	const env = $.NSProcessInfo.processInfo.environment;
	const showPoster = ObjC.unwrap(env.objectForKey("show_poster"));
	return showPoster === "1" || showPoster === "true";
})();

/**
 * Reads text file if exists
 * @param {string} filepath - File path
 * @param {Object} fileManager - NSFileManager instance
 * @returns {string|null} File content or null
 */
function readTextFile(filepath, fileManager) {
	if (!fileManager.fileExistsAtPath(filepath)) return null;

	const data = $.NSData.dataWithContentsOfFile(filepath);
	if (!data) return null;

	return $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding)
		.js;
}

/**
 * Writes text file
 * @param {string} filepath - File path
 * @param {string} content - Content to write
 */
function writeTextFile(filepath, content) {
	const nsString = $.NSString.stringWithString(content);
	nsString.writeToFileAtomicallyEncodingError(
		filepath,
		true,
		$.NSUTF8StringEncoding,
		$()
	);
}

function makeTempFilePath(prefix) {
	return `/tmp/${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}.json`;
}

function buildNoResultsItems(searchQuery) {
	return [
		{
			title: "No results found",
			subtitle: `No JustWatch results for "${searchQuery}"`,
			icon: { path: ICON },
			valid: false,
		},
	];
}

function buildErrorItems(error) {
	return [
		{
			title: "Error",
			subtitle: error.message || String(error),
			icon: { path: ICON },
			valid: false,
		},
	];
}

function runCurlJson(url, payload, timeoutSeconds) {
	const tmpFile = makeTempFilePath("jw_request");
	writeTextFile(tmpFile, JSON.stringify(payload));

	try {
		const task = $.NSTask.alloc.init;
		task.setLaunchPath("/usr/bin/curl");
		task.setArguments([
			"-s",
			"--max-time",
			String(timeoutSeconds),
			"-X",
			"POST",
			url,
			"-H",
			"Content-Type: application/json",
			"--data-binary",
			`@${tmpFile}`,
		]);

		const pipe = $.NSPipe.pipe;
		task.setStandardOutput(pipe);
		task.setStandardError($.NSPipe.pipe);
		task.launch;
		task.waitUntilExit;

		const data = pipe.fileHandleForReading.readDataToEndOfFile;
		if (!data || data.length === 0) return null;

		const jsonString = $.NSString.alloc.initWithDataEncoding(
			data,
			$.NSUTF8StringEncoding
		).js;

		return JSON.parse(jsonString);
	} catch (e) {
		return null;
	} finally {
		$.NSFileManager.defaultManager.removeItemAtPathError($(tmpFile), $());
	}
}

/**
 * Creates result data with optional Alfred cache
 * @param {Object[]} items - Array of Alfred items
 * @param {boolean} useAlfredCache - Whether to add Alfred cache directive
 * @returns {Object} Result data object
 */
function createResultData(items, useAlfredCache = false) {
	const result = { items: items };
	if (useAlfredCache) {
		result.cache = { seconds: 30, loosereload: true };
	}
	return result;
}

/**
 * Downloads a poster image synchronously (small version)
 * @param {string} posterId - Unique ID for caching
 * @param {string} posterUrl - Template URL from JustWatch
 * @param {string} imagesDir - Directory to save images
 * @param {Object} fileManager - NSFileManager instance
 * @returns {string} Local file path or default icon
 */
function downloadPoster(posterId, posterUrl, imagesDir, fileManager) {
	if (!posterUrl || !SHOW_POSTER) return ICON;

	const filepath = `${imagesDir}/${posterId}.jpg`;

	// Return cached if exists
	if (fileManager.fileExistsAtPath(filepath)) {
		return filepath;
	}

	// Build URL with SMALL size (s166 instead of s718)
	const fullUrl = `https://images.justwatch.com${posterUrl}`
		.replace("{profile}", "s166")
		.replace("{format}", "jpg");

	try {
		const task = $.NSTask.alloc.init;
		task.setLaunchPath("/usr/bin/curl");
		task.setArguments([
			"-sL", // Silent + follow redirects
			"--max-time",
			"3", // Timeout
			"--compressed", // Accept compression
			"-o",
			filepath,
			fullUrl,
		]);

		task.setStandardError($.NSPipe.pipe);
		task.launch;
		task.waitUntilExit;

		// Verify file was created and has content
		if (
			task.terminationStatus === 0 &&
			fileManager.fileExistsAtPath(filepath)
		) {
			const attrs = fileManager.attributesOfItemAtPathError(
				$(filepath),
				$()
			);
			const fileSize = ObjC.unwrap(attrs.objectForKey("NSFileSize"));

			if (fileSize > 1000) {
				return filepath;
			}
		}

		// Clean up failed download
		if (fileManager.fileExistsAtPath(filepath)) {
			fileManager.removeItemAtPathError($(filepath), $());
		}
	} catch (e) {
		// Ignore errors
	}

	return ICON;
}

/**
 * Cleans old images keeping only N most recent
 * @param {string} cacheDir - Cache directory
 * @param {Object} fileManager - NSFileManager instance
 * @param {number} maxFiles - Maximum files to keep
 */
function cleanupImageCache(cacheDir, fileManager, maxFiles = 200) {
	try {
		const imagesDir = `${cacheDir}/images`;

		if (!fileManager.fileExistsAtPath(imagesDir)) return;

		const files = fileManager.contentsOfDirectoryAtPathError(
			$(imagesDir),
			$()
		);
		if (!files || files.count === 0) return;

		const imageFiles = [];
		for (let i = 0; i < files.count; i++) {
			const filename = ObjC.unwrap(files.objectAtIndex(i));
			if (filename.match(/\.(jpg|jpeg|png)$/i)) {
				const filepath = `${imagesDir}/${filename}`;
				const attrs = fileManager.attributesOfItemAtPathError(
					$(filepath),
					$()
				);
				if (attrs) {
					const modDate = ObjC.unwrap(
						attrs.objectForKey("NSFileModificationDate")
					);
					imageFiles.push({
						path: filepath,
						modTime: modDate.timeIntervalSince1970,
					});
				}
			}
		}

		if (imageFiles.length <= maxFiles) return;

		imageFiles.sort((a, b) => b.modTime - a.modTime);

		for (let i = maxFiles; i < imageFiles.length; i++) {
			fileManager.removeItemAtPathError($(imageFiles[i].path), $());
		}
	} catch (e) {
		// Ignore cleanup errors
	}
}

/**
 * Converts JustWatch results to Alfred items
 * @param {Object[]} edges - Array of result edges from GraphQL
 * @param {string} cacheDir - Cache directory for images
 * @param {Object} fileManager - NSFileManager instance
 * @returns {Object[]} Array of Alfred item objects
 */
function makeItems(edges, cacheDir, fileManager, searchQuery) {
	const imagesDir = `${cacheDir}/images`;
	// Only create images directory if SHOW_POSTER is enabled
	if (SHOW_POSTER) {
		fileManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(
			$(imagesDir),
			true,
			$(),
			$()
		);
	}

	return edges.map((edge) => {
		const node = edge.node;
		const content = node.content;

		const title = content.title || "Unknown Title";
		const year = content.originalReleaseYear || "";
		const type = node.objectType === "MOVIE" ? "🎬 Movie" : "📺 Show";

		let subtitle = type;
		if (year) subtitle += ` (${year})`;

		const jwUrl = `https://www.justwatch.com${content.fullPath}`;

		// Download poster (with timeout and small size)
		const posterPath = downloadPoster(
			node.id,
			content.posterUrl,
			imagesDir,
			fileManager
		);

		return {
			uid: node.id,
			title: title,
			subtitle: subtitle,
			arg: node.id,
			icon: { path: posterPath },
			quicklookurl: jwUrl,
			valid: true,
			variables: {
				search_query: searchQuery,
			},
			mods: {
				cmd: {
					subtitle: "⌘ Open JustWatch info in Browser",
					arg: jwUrl,
				},
				// TODO: Add IMDb search into Alfred workflow and link here
				// alt: {
				// 	subtitle: "⌥ Search on IMDb",
				// 	arg: imdbSearchUrl,
				// },
			},
		};
	});
}

/**
 * Fetches suggestions from JustWatch GraphQL API using curl
 * @param {string} query - The search query
 * @param {string} country - Country code
 * @param {string} language - Language code
 * @param {number} maxResults - Maximum number of results
 * @returns {Object[]} Array of edges with results
 */
function fetchSuggestions(query, country, language, maxResults) {
	const graphqlQuery = {
		query: `query GetSearchTitles($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
            popularTitles(country: $country, first: $first, filter: $filter) {
                edges {
                    node {
                        id
                        objectType
                        content(country: $country, language: $language) {
                            title
                            originalReleaseYear
                            posterUrl
                            fullPath
                        }
                    }
                }
            }
        }`,
		variables: {
			country: country,
			language: language,
			first: maxResults,
			filter: {
				searchQuery: query,
			},
		},
	};

	const response = runCurlJson(JUSTWATCH_GRAPHQL_URL, graphqlQuery, 3);
	return response?.data?.popularTitles?.edges || [];
}

/**
 * Gets current configuration hash
 * @param {string} country - Country code
 * @param {string} language - Language code
 * @param {number} maxResults - Max results
 * @returns {string} Configuration identifier
 */
function getConfigHash(country, language, maxResults) {
	return `${country}_${language}_${maxResults}`;
}

/**
 * Clears all cache (searches, images, offers)
 * @param {string} cacheDir - Cache directory
 * @param {Object} fileManager - NSFileManager instance
 */
function clearAllCache(cacheDir, fileManager) {
	try {
		// Remove cache.json
		const cacheFile = `${cacheDir}/cache.json`;
		if (fileManager.fileExistsAtPath(cacheFile)) {
			fileManager.removeItemAtPathError($(cacheFile), $());
		}

		// Remove offers_cache.json
		const offersFile = `${cacheDir}/offers_cache.json`;
		if (fileManager.fileExistsAtPath(offersFile)) {
			fileManager.removeItemAtPathError($(offersFile), $());
		}

		// Remove all images
		const imagesDir = `${cacheDir}/images`;
		if (fileManager.fileExistsAtPath(imagesDir)) {
			fileManager.removeItemAtPathError($(imagesDir), $());
		}
	} catch (e) {
		// Ignore errors
	}
}

/**
 * Checks if configuration changed and clears cache if needed
 * @param {string} cacheDir - Cache directory
 * @param {Object} fileManager - NSFileManager instance
 * @param {string} currentConfig - Current configuration hash
 * @returns {boolean} True if cache was cleared
 */
function checkAndUpdateConfig(cacheDir, fileManager, currentConfig) {
	const configFile = `${cacheDir}/config.json`;

	// Read stored config
	const storedConfigData = readTextFile(configFile, fileManager);
	let storedConfig = null;

	if (storedConfigData) {
		try {
			const configData = JSON.parse(storedConfigData);
			storedConfig = configData.hash;
		} catch (e) {
			storedConfig = null;
		}
	}

	// If config changed, clear all cache
	if (storedConfig !== currentConfig) {
		clearAllCache(cacheDir, fileManager);

		// Save new config
		writeTextFile(configFile, JSON.stringify({ hash: currentConfig }));
	}
}

/**
 * Main Alfred Script Filter entry point
 * @param {string[]} argv - Command line arguments (query)
 * @returns {string} JSON string for Alfred Script Filter
 */
function run(argv) {
	const searchQuery = argv[0]?.trim() || "";

	if (!searchQuery) {
		return JSON.stringify(createResultData([]));
	}

	if (searchQuery.length < 3) {
		return JSON.stringify(
			createResultData([
				{
					title: "Keep typing...",
					subtitle: "Type at least 3 characters to search JustWatch",
					icon: { path: ICON },
					valid: false,
				},
			])
		);
	}

	// Read Alfred workflow variables
	const env = $.NSProcessInfo.processInfo.environment;
	const country = ObjC.unwrap(env.objectForKey("default_country"));
	const language = ObjC.unwrap(env.objectForKey("default_language"));
	const maxResultsValue = parseInt(ObjC.unwrap(env.objectForKey("n_result")), 10);
	const maxResults = Number.isFinite(maxResultsValue) && maxResultsValue > 0 ? maxResultsValue : 10;

	// Setup cache directory
	const workflowCache = ObjC.unwrap(
		env.objectForKey("alfred_workflow_cache")
	);
	const cacheDir = workflowCache || "/tmp/alfred-justwatch-cache";
	const fileManager = $.NSFileManager.defaultManager;

	fileManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(
		$(cacheDir),
		true,
		$(),
		$()
	);

	// Check if configuration changed
	const currentConfig = getConfigHash(country, language, maxResults);
	checkAndUpdateConfig(cacheDir, fileManager, currentConfig);

	const cacheFile = `${cacheDir}/cache.json`;

	// Cleanup image cache occasionally (5% probability)
	if (SHOW_POSTER && Math.random() < 0.05) {
		cleanupImageCache(cacheDir, fileManager, Math.max(maxResults * 20, IMAGE_CACHE_LIMIT));
	}

	if (!SHOW_POSTER) {
		try {
			const results = fetchSuggestions(searchQuery, country, language, maxResults);
			const items =
				results.length > 0
					? makeItems(results, cacheDir, fileManager, searchQuery)
					: buildNoResultsItems(searchQuery);
			return JSON.stringify(createResultData(items, true));
		} catch (error) {
			return JSON.stringify(createResultData(buildErrorItems(error), true));
		}
	}

	let cache = {};
	const cacheData = readTextFile(cacheFile, fileManager);
	if (cacheData) {
		try {
			cache = JSON.parse(cacheData);
		} catch (e) {
			cache = {};
		}
	}

	const queryKey = searchQuery.toLowerCase();
	const currentTime = Math.floor(Date.now() / 1000);

	if (
		cache[queryKey] &&
		cache[queryKey].timestamp &&
		currentTime - cache[queryKey].timestamp < SEARCH_CACHE_TTL
	) {
		return JSON.stringify(cache[queryKey].data);
	}

	try {
		const results = fetchSuggestions(searchQuery, country, language, maxResults);
		const items =
			results.length > 0
				? makeItems(results, cacheDir, fileManager, searchQuery)
				: buildNoResultsItems(searchQuery);
		const resultData = createResultData(items);

		cache[queryKey] = {
			data: resultData,
			timestamp: currentTime,
		};

		const entries = Object.entries(cache).filter(
			([key]) => !key.startsWith("_")
		);
		if (entries.length > MAX_CACHE_ENTRIES) {
			entries.sort(
				(a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0)
			);
			cache = Object.fromEntries(entries.slice(0, MAX_CACHE_ENTRIES));
		}

		writeTextFile(cacheFile, JSON.stringify(cache));

		return JSON.stringify(resultData);
	} catch (error) {
		return JSON.stringify(createResultData(buildErrorItems(error)));
	}
}
