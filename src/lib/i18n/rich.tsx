import { Fragment, type ReactNode } from "react";

/**
 * A translated sentence with links (or bold bits) inside it, wherever each
 * language's word order puts them. The text marks them <0>like this</0>,
 * <1>and this</1>; parts[n] turns each marked label into an element.
 *   rich("Nobody here. <0>Call someone out</0>.", [(s) => <Link href="/fighters">{s}</Link>])
 * Unmarked text stays plain; a marker with no part keeps its label as text.
 */
export function rich(text: string, parts: ((label: string) => ReactNode)[]): ReactNode {
  const out: ReactNode[] = [];
  const re = /<(\d+)>(.*?)<\/\1>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const part = parts[Number(m[1])];
    out.push(<Fragment key={m.index}>{part ? part(m[2]) : m[2]}</Fragment>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
