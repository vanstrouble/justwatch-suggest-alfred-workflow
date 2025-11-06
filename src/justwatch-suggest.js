ObjC.import("Foundation");
ObjC.import("stdlib");

const ICON = "icon.png";
const JUSTWATCH_GRAPHQL_URL = "https://apis.justwatch.com/graphql";
const DEFAULT_COUNTRY = "MX";
const DEFAULT_LANGUAGE = "es";

/**
 * Converts JustWatch results to Alfred items
 * @param {Object[]} edges - Array of result edges from GraphQL
 * @returns {Object[]} Array of Alfred item objects
 */
function makeItems(edges) {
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

	return edges.map((edge) => {
		const node = edge.node;
		const content = node.content;

		const title = content.title || "Unknown Title";
		const year = content.originalReleaseYear || "";
		const type = node.objectType === "MOVIE" ? "Movie" : "Show";

		let subtitle = type;
		if (year) subtitle += ` (${year})`;

		const jwUrl = `https://www.justwatch.com${content.fullPath}`;

		return {
			uid: node.id,
			title: title,
			subtitle: subtitle,
			arg: jwUrl,
			icon: { path: ICON },
			quicklookurl: jwUrl,
			valid: true,
		};
	});
}

/**
 * Fetches suggestions from JustWatch GraphQL API using curl
 * @param {string} query - The search query
 * @returns {Object[]} Array of edges with results
 */
function fetchSuggestions(query) {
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
			country: DEFAULT_COUNTRY,
			language: DEFAULT_LANGUAGE,
			first: 20,
			filter: {
				searchQuery: query,
			},
		},
	};

	const jsonBody = JSON.stringify(graphqlQuery);

	try {
		// Use /bin/sh to execute curl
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

	const results = fetchSuggestions(query);
	const items = makeItems(results);

	return JSON.stringify({ items });
}
