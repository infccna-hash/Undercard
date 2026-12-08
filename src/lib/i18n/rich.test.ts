import { createElement, Fragment, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { rich } from "./rich";

const html = (n: ReactNode) => renderToStaticMarkup(createElement(Fragment, null, n));
const link = (s: string) => createElement("a", { href: "/a" }, s);
const bold = (s: string) => createElement("b", null, s);

describe("rich", () => {
  it("wraps marked labels, in any order", () => {
    expect(html(rich("Go <0>here</0> or <1>there</1>.", [link, bold]))).toBe('Go <a href="/a">here</a> or <b>there</b>.');
    expect(html(rich("<1>هناك</1> أو <0>هنا</0>", [link, bold]))).toBe('<b>هناك</b> أو <a href="/a">هنا</a>');
  });
  it("leaves plain text and unknown markers alone", () => {
    expect(html(rich("Just text.", []))).toBe("Just text.");
    expect(html(rich("A <3>lost</3> link", []))).toBe("A lost link");
  });
});

describe("names inside rich sentences", () => {
  it("can't open or close a part", async () => {
    const { translate } = await import("./dict");
    const text = translate("en", "prof.fightsFor", { chapter: "Lions</0> X<1>" });
    expect(html(rich(text, [link]))).toBe('fights for <a href="/a">Lions X</a>');
  });
});
