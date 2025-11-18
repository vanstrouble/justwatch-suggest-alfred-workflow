ObjC.import("Foundation");
ObjC.import("stdlib");

const JUSTWATCH_GRAPHQL_URL = "https://apis.justwatch.com/graphql";
const CACHE_EXPIRY = 3600; // 1 hour - offers don't change frequently
const CURL_TIMEOUT = 5; // 5 seconds max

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
 * Fetches title offers from JustWatch GraphQL API using curl
 * @param {string} nodeId - The title node ID
 * @param {string} country - Country code
 * @param {string} language - Language code
 * @returns {Object|null} Response data or null
 */
function fetchTitleOffers(nodeId, country, language) {
	const graphqlQuery = {
		query: `query GetTitleOffers($nodeId: ID!, $country: Country!, $language: Language!) {
			node(id: $nodeId) {
				... on MovieOrShow {
					id
					objectType
					content(country: $country, language: $language) {
						title
						fullPath
					}
					offers(country: $country, platform: WEB) {
						monetizationType
						presentationType
						retailPrice(language: $language)
						package {
							clearName
							icon
						}
					}
				}
			}
		}`,
		variables: {
			nodeId: nodeId,
			country: country,
			language: language,
		},
	};

	const jsonBody = JSON.stringify(graphqlQuery);

	try {
		const task = $.NSTask.alloc.init;
		task.setLaunchPath("/bin/sh");
		task.setArguments([
			"-c",
			`/usr/bin/curl -s --max-time ${CURL_TIMEOUT} -X POST "${JUSTWATCH_GRAPHQL_URL}" -H "Content-Type: application/json" -d '${jsonBody}'`,
		]);

		const pipe = $.NSPipe.pipe;
		task.setStandardOutput(pipe);
		task.setStandardError($.NSPipe.pipe);

		task.launch;
		task.waitUntilExit;

		const data = pipe.fileHandleForReading.readDataToEndOfFile;

		if (!data || data.length === 0) {
			return null;
		}

		const jsonString = $.NSString.alloc.initWithDataEncoding(
			data,
			$.NSUTF8StringEncoding
		).js;

		return JSON.parse(jsonString);
	} catch (e) {
		return null;
	}
}

/**
 * Groups offers by monetization type
 * @param {Object[]} offers - Array of offer objects
 * @returns {Object} Grouped offers
 */
function groupOffers(offers) {
	const grouped = {};
	offers.forEach((offer) => {
		const type = offer.monetizationType;
		if (!grouped[type]) {
			grouped[type] = [];
		}
		grouped[type].push(offer);
	});
	return grouped;
}

/**
 * Normalizes service names for better deduplication
 * @param {string} name - Service name
 * @returns {string} Normalized name
 */
function normalizeServiceName(name) {
	// Remove quality indicators and normalize
	return name
		.replace(/\s+(Standard\s+with\s+Ads?|Amazon\s+Channel|Plus)/gi, "")
		.trim();
}

/**
 * Deduplicates offers by service name, keeping the best quality/price
 * @param {Object[]} offers - Array of offer objects
 * @returns {Object[]} Deduplicated offers
 */
function deduplicateOffers(offers) {
	const seen = new Map();

	offers.forEach((offer) => {
		const serviceName = offer.package.clearName;
		const normalizedName = normalizeServiceName(serviceName);

		if (!seen.has(normalizedName)) {
			seen.set(normalizedName, offer);
		} else {
			// Prefer non-ad tiers and offers with price info
			const existing = seen.get(normalizedName);
			const isAdFree = !serviceName.toLowerCase().includes("ads");
			const existingIsAdFree = !existing.package.clearName
				.toLowerCase()
				.includes("ads");

			if (
				(isAdFree && !existingIsAdFree) ||
				(!existing.retailPrice && offer.retailPrice)
			) {
				seen.set(normalizedName, offer);
			}
		}
	});

	return Array.from(seen.values());
}

/**
 * Gets priority order for monetization types
 * @param {string} type - Monetization type
 * @returns {number} Priority (lower is higher priority)
 */
function getTypePriority(type) {
	const priorities = {
		FLATRATE: 0,
		FREE: 1,
		ADS: 2,
		RENT: 3,
		BUY: 4,
	};
	return priorities[type] ?? 99;
}

/**
 * Sorts services alphabetically within each type
 * @param {Object[]} offers - Array of offer objects
 * @returns {Object[]} Sorted offers
 */
function sortOffers(offers) {
	return offers.sort((a, b) =>
		a.package.clearName.localeCompare(b.package.clearName, "es")
	);
}

/**
 * Generates Markdown from title data
 * @param {Object} node - Node data from GraphQL
 * @returns {string} Markdown formatted string
 */
function generateMarkdown(node) {
	const title = node.content?.title || "Unknown Title";
	const offers = node.offers || [];

	let markdown = `# ${title}\n\n`;

	if (offers.length === 0) {
		markdown += "## ℹ️ No offers available\n\n";
		markdown +=
			"This title is not currently available on streaming services.\n";
		return markdown;
	}

	const grouped = groupOffers(offers);

	const typeNames = {
		FLATRATE: "📺 Included with subscription",
		RENT: "💵 Rent",
		BUY: "🛒 Buy",
		FREE: "🆓 Free with ads",
		ADS: "📢 Free with ads",
	};

	// Sort types by priority
	const sortedTypes = Object.keys(grouped).sort(
		(a, b) => getTypePriority(a) - getTypePriority(b)
	);

	sortedTypes.forEach((type) => {
		const typeName = typeNames[type] || type;
		markdown += `## ${typeName}\n\n`;

		// Deduplicate and sort offers for this monetization type
		const uniqueOffers = deduplicateOffers(grouped[type]);
		const sortedOffers = sortOffers(uniqueOffers);

		sortedOffers.forEach((offer) => {
			const service = offer.package.clearName;
			const price = offer.retailPrice || "";
			markdown += `- **${service}**`;
			if (price) {
				markdown += ` - ${price}`;
			}
			markdown += "\n";
		});

		markdown += "\n";
	});

	return markdown;
}

/**
 * Gets current configuration hash
 * @param {string} country - Country code
 * @param {string} language - Language code
 * @returns {string} Configuration identifier
 */
function getConfigHash(country, language) {
	return `${country}_${language}`;
}

/**
 * Checks if configuration changed and clears offers cache if needed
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

	// If config changed, clear offers cache
	if (storedConfig !== currentConfig) {
		const offersFile = `${cacheDir}/offers_cache.json`;
		if (fileManager.fileExistsAtPath(offersFile)) {
			fileManager.removeItemAtPathError($(offersFile), $());
		}

		// Save new config (justwatch-suggest.js will also update this)
		writeTextFile(configFile, JSON.stringify({
			hash: currentConfig,
			timestamp: Math.floor(Date.now() / 1000)
		}));

		return true;
	}

	return false;
}

/**
 * Main entry point for Alfred Run Script
 * @param {string[]} argv - Command line arguments (nodeId)
 * @returns {string} Markdown formatted output
 */
function run(argv) {
	const nodeId = argv[0]?.trim() || "";

	if (!nodeId) {
		return "# Error\n\nNo title ID provided.";
	}

	// Read Alfred workflow variables
	const env = $.NSProcessInfo.processInfo.environment;
	const country = ObjC.unwrap(env.objectForKey("default_country"));
	const language = ObjC.unwrap(env.objectForKey("default_language"));

	// Setup cache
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
	const currentConfig = getConfigHash(country, language);
	checkAndUpdateConfig(cacheDir, fileManager, currentConfig);

	const cacheFile = `${cacheDir}/offers_cache.json`;
	const currentTime = Math.floor(Date.now() / 1000);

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

	// Check cache for this nodeId
	if (
		cache[nodeId] &&
		cache[nodeId].timestamp &&
		currentTime - cache[nodeId].timestamp < CACHE_EXPIRY
	) {
		return cache[nodeId].markdown;
	}

	// Fetch fresh data
	try {
		const response = fetchTitleOffers(nodeId, country, language);

		if (!response || !response.data || !response.data.node) {
			return "# Error\n\nNo information found for this title.";
		}

		const node = response.data.node;
		const markdown = generateMarkdown(node);

		// Update cache
		cache[nodeId] = {
			markdown: markdown,
			timestamp: currentTime,
		};

		// Clean old cache entries (keep last 20 offers)
		const entries = Object.entries(cache);
		if (entries.length > 20) {
			entries.sort(
				(a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0)
			);
			cache = Object.fromEntries(entries.slice(0, 20));
		}

		writeTextFile(cacheFile, JSON.stringify(cache));

		return markdown;
	} catch (error) {
		// Try to return stale cache on error
		if (cache[nodeId] && cache[nodeId].markdown) {
			return cache[nodeId].markdown;
		}

		return `# Error\n\nCould not fetch information: ${
			error.message || String(error)
		}`;
	}
}
