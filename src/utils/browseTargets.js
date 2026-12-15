// Browse tags on https://www.urbandictionary.com/browse (slug -> display name)
const TAGS = [
	{ slug: "pets-animals", name: "Animals" },
	{ slug: "body-adult-content", name: "Bodily Functions" },
	{ slug: "drugs", name: "Drugs" },
	{ slug: "entertainment-media", name: "Entertainment" },
	{ slug: "food-drink", name: "Food" },
	{ slug: "heritage", name: "Heritage" },
	{ slug: "people-identity", name: "Identity" },
	{ slug: "places", name: "Places" },
	{ slug: "politics", name: "Politics" },
	{ slug: "general-profanity", name: "Profanity" },
	{ slug: "reactions", name: "Reactions" },
	{ slug: "sexual-content", name: "Sexual Content" },
	{ slug: "life-society", name: "Society" },
	{ slug: "technology", name: "Technology" },
	{ slug: "vehicles", name: "Vehicles" },
];

// Accepts a display name ("Bodily Functions") or a slug, case-insensitive.
function resolveTag(value) {
	if (typeof value !== "string") return null;
	const v = value.trim().toLowerCase();
	return (
		TAGS.find((t) => t.slug === v || t.name.toLowerCase() === v) || null
	);
}

// A-Z (any case) -> "a"-"z", "*" -> "num"
function characterToSlug(character) {
	return character === "*" ? "num" : String(character).toLowerCase();
}

module.exports = { TAGS, resolveTag, characterToSlug };
