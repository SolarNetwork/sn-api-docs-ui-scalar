import test from "ava";

import { documentHash, slugOf } from "../../main/ts/documents.js";

test("slugOf", (t) => {
	t.is(slugOf("SolarQuery"), "solarquery");
	t.is(slugOf(" Solar User (beta) "), "solar-user-beta");
});

test("documentHash:oneSpec", (t) => {
	const slugs = ["solarquery"];
	t.is(documentHash("#tag/datum/GET/datum/list", slugs), undefined);
	t.is(
		documentHash("#solarquery/tag/datum/GET/datum/list", slugs),
		"#tag/datum/GET/datum/list",
	);
	t.is(documentHash("#solarquery", slugs), "");
	t.is(documentHash("", slugs), undefined);
	t.is(documentHash("#", slugs), undefined);
});

test("documentHash:severalSpecs", (t) => {
	const slugs = ["solarquery", "solaruser"];
	t.is(
		documentHash("#tag/datum/GET/datum/list", slugs),
		"#solarquery/tag/datum/GET/datum/list",
		"the default spec's",
	);
	t.is(documentHash("#solaruser/tag/x", slugs), undefined);
	t.is(documentHash("#solarquery/models", slugs), undefined);
	t.is(
		documentHash("description/introduction", slugs),
		"#solarquery/description/introduction",
	);
	t.is(documentHash("", slugs), undefined);
});

test("documentHash:noSpecs", (t) => {
	t.is(documentHash("#tag/x", []), undefined);
});
