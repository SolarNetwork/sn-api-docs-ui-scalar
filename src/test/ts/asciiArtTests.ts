import test from "ava";

import { cssString } from "../../main/ts/asciiArt.js";

test("cssString:lines", (t) => {
	t.is(cssString("  ab\n c\n"), '"  ab\\A  c"');
});

test("cssString:escapes", (t) => {
	t.is(cssString('a"b\\c'), '"a\\"b\\\\c"');
});

test("cssString:windowsLineEndings", (t) => {
	t.is(cssString("a\r\nb"), '"a\\A b"');
});
