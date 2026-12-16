const { test } = require("node:test");
const assert = require("node:assert");
const validateQueryParams = require("../src/utils/validateQueryParams");
const { validateBrowseTarget } = validateQueryParams;
const { resolveTag, characterToSlug, TAGS } = require("../src/utils/browseTargets");

test("character accepts A-Z case-insensitively, *, and new", () => {
	for (const c of ["A", "a", "z", "*", "new"])
		assert.strictEqual(validateQueryParams({ character: c }).valid, true, c);
	for (const c of ["ab", "1", "#", ""])
		assert.strictEqual(validateQueryParams({ character: c }).valid, false, c);
});

test("tag accepts display names and slugs, case-insensitive", () => {
	for (const t of ["animals", "Bodily Functions", "bodily functions", "pets-animals", "SEXUAL CONTENT"])
		assert.strictEqual(validateQueryParams({ tag: t }).valid, true, t);
	assert.strictEqual(validateQueryParams({ tag: "nope" }).valid, false);
});

test("resolveTag and characterToSlug", () => {
	assert.strictEqual(TAGS.length, 15);
	assert.strictEqual(resolveTag("Bodily Functions").slug, "body-adult-content");
	assert.strictEqual(resolveTag("food-drink").name, "Food");
	assert.strictEqual(resolveTag("x"), null);
	assert.strictEqual(characterToSlug("*"), "num");
	assert.strictEqual(characterToSlug("Q"), "q");
});

test("validateBrowseTarget: both or neither is invalid", () => {
	assert.strictEqual(validateBrowseTarget({ character: "A", tag: "food" }).valid, false);
	assert.strictEqual(validateBrowseTarget({}).valid, false);
	assert.strictEqual(validateBrowseTarget({ character: "A" }).valid, true);
	assert.strictEqual(validateBrowseTarget({ tag: "food" }).valid, true);
});

test("existing params keep working", () => {
	assert.strictEqual(validateQueryParams({ limit: "5", page: "2", multiPage: "2-4" }).valid, true);
	assert.strictEqual(validateQueryParams({ multiPage: "4-2" }).valid, false);
	assert.strictEqual(validateQueryParams({ strict: "maybe" }).valid, false);
});
