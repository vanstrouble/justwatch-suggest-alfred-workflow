ObjC.import("Foundation");
ObjC.import("stdlib");

const ICON = "icon.png";
const JUSTWATCH_GRAPHQL_URL = "https://apis.justwatch.com/graphql";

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

/**
 * Downloads a poster image synchronously (small version)
 * @param {string} posterId - Unique ID for caching
 * @param {string} posterUrl - Template URL from JustWatch
 * @param {string} imagesDir - Directory to save images
 * @param {Object} fileManager - NSFileManager instance
 * @returns {string} Local file path or default icon
 */
function downloadPoster(posterId, posterUrl, imagesDir, fileManager) {
	if (!posterUrl) return ICON;

	const filepath = `${imagesDir}/${posterId}.jpg`;

	// Return cached if exists
	if (fileManager.fileExistsAtPath(filepath)) {
		return filepath;
	}

	// Build URL with SMALL size (s166 instead of s718)
	const fullUrl = `https://images.justwatch.com${posterUrl}`
		.replace("{profile}", "s166") // 166px width - mucho más ligero
		.replace("{format}", "jpg");

	try {
		// Download synchronously
		const task = $.NSTask.alloc.init;
		task.setLaunchPath("/usr/bin/curl");
		task.setArguments([
			"-s", // Silent
			"-m",
			"3", // Max 3 seconds timeout
			"-o",
			filepath,
			fullUrl,
		]);

		const errorPipe = $.NSPipe.pipe;
		task.setStandardError(errorPipe);

		task.launch;
		task.waitUntilExit; // Wait for completion

		const exitCode = task.terminationStatus;

		// Verify file was created and has content
		if (exitCode === 0 && fileManager.fileExistsAtPath(filepath)) {
			const attrs = fileManager.attributesOfItemAtPathError(
				$(filepath),
				$()
			);
			const fileSize = ObjC.unwrap(attrs.objectForKey("NSFileSize"));

			if (fileSize > 1000) {
				// At least 1KB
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
function makeItems(edges, cacheDir, fileManager) {
	if (!edges || edges.length === 0) {
		return [
			{
				title: "No results found",
				subtitle: "Try a different search term",
				icon: { path: ICON },
				valid: false,
			},
		];
	}

	const imagesDir = `${cacheDir}/images`;
	fileManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(
		$(imagesDir),
		true,
		$(),
		$()
	);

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
			arg: jwUrl,
			icon: { path: posterPath },
			quicklookurl: jwUrl,
			valid: true,
            mods: {
                cmd: {
                    subtitle: 'View streaming services',
                    arg: node.id
                }
            }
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

	const jsonBody = JSON.stringify(graphqlQuery);

	try {
		const task = $.NSTask.alloc.init;
		task.setLaunchPath("/bin/sh");
		task.setArguments([
			"-c",
			`/usr/bin/curl -s -X POST "${JUSTWATCH_GRAPHQL_URL}" -H "Content-Type: application/json" -d '${jsonBody}'`,
		]);

		const pipe = $.NSPipe.pipe;
		task.setStandardOutput(pipe);
		task.setStandardError($.NSPipe.pipe);

		task.launch;
		task.waitUntilExit;

		const data = pipe.fileHandleForReading.readDataToEndOfFile;

		if (!data || data.length === 0) {
			return [];
		}

		const jsonString = $.NSString.alloc.initWithDataEncoding(
			data,
			$.NSUTF8StringEncoding
		).js;

		const response = JSON.parse(jsonString);

		if (
			response.data &&
			response.data.popularTitles &&
			response.data.popularTitles.edges
		) {
			return response.data.popularTitles.edges;
		}

		return [];
	} catch (e) {
		return [];
	}
}

/**
 * Main Alfred Script Filter entry point
 * @param {string[]} argv - Command line arguments (query)
 * @returns {string} JSON string for Alfred Script Filter
 */
function run(argv) {
	const query = argv[0]?.trim() || "";

	if (!query) {
		return JSON.stringify({ items: [] });
	}

	if (query.length < 3) {
		return JSON.stringify({
			items: [
				{
					title: "Keep typing...",
					subtitle: "Type at least 3 characters to search JustWatch",
					icon: { path: ICON },
					valid: false,
				},
			],
		});
	}

	// Read Alfred workflow variables
	const env = $.NSProcessInfo.processInfo.environment;
	const country = ObjC.unwrap(env.objectForKey("default_country"));
	const language = ObjC.unwrap(env.objectForKey("default_language"));
	const maxResults = parseInt(
		ObjC.unwrap(env.objectForKey("n_result")),
		10
	);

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

	const cacheFile = `${cacheDir}/cache.json`;

	// Read existing cache
	let cache = {};
	const cacheData = readTextFile(cacheFile, fileManager);
	if (cacheData) {
		try {
			cache = JSON.parse(cacheData);
		} catch (e) {
			cache = {};
		}
	}

	const queryKey = query.toLowerCase();
	const currentTime = Math.floor(Date.now() / 1000);
	const cacheExpiry = 300; // 5 minutes

	// Return cached data if valid (skip image downloads)
	if (
		cache[queryKey] &&
		cache[queryKey].timestamp &&
		currentTime - cache[queryKey].timestamp < cacheExpiry
	) {
		return JSON.stringify(cache[queryKey].data);
	}

	// Cleanup image cache occasionally (5% probability)
	if (Math.random() < 0.05) {
		cleanupImageCache(cacheDir, fileManager, 200);
	}

	// Fetch fresh data
	try {
		const results = fetchSuggestions(query, country, language, maxResults);

		let resultData;
		if (!results || results.length === 0) {
			resultData = {
				items: [
					{
						title: "No results found",
						subtitle: `No JustWatch results for "${query}"`,
						icon: { path: ICON },
						valid: false,
					},
				],
			};
		} else {
			resultData = {
				items: makeItems(results, cacheDir, fileManager),
			};
		}

		// Update cache
		cache[queryKey] = {
			data: resultData,
			timestamp: currentTime,
		};

		// Clean old cache entries (keep last 20 searches)
		const entries = Object.entries(cache).filter(
			([key]) => !key.startsWith("_")
		);
		if (entries.length > 20) {
			entries.sort(
				(a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0)
			);
			cache = Object.fromEntries(entries.slice(0, 20));
		}

		writeTextFile(cacheFile, JSON.stringify(cache));

		return JSON.stringify(resultData);
	} catch (error) {
		return JSON.stringify({
			items: [
				{
					title: "Error",
					subtitle: error.message || String(error),
					icon: { path: ICON },
					valid: false,
				},
			],
		});
	}
}
