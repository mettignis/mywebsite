import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { visit } from "unist-util-visit";
import type { Root, PhrasingContent } from "mdast";
import { assetHref, headingId, resolveLink, safeExternal, type Note } from "@/lib/research/model";

export function Markdown({ note, notes, assets }: { note: Note; notes: Note[]; assets: string[] }) {
  function wikiLinks() {
    return (tree: Root) => {
      const first = tree.children[0];
      if (first?.type === "heading" && first.depth === 1) {
        const title: string[] = [];
        visit(first, "text", node => { title.push(node.value); });
        if (title.join("").trim() === note.title.trim()) tree.children.shift();
      }
      visit(tree, "text", (node, index, parent) => {
        if (!parent || index === undefined || parent.type === "link" || !node.value.includes("[[")) return;
        const nodes: PhrasingContent[] = [];
        let last = 0;
        for (const match of node.value.matchAll(/(!?)\[\[([^\]\n]+)\]\]/g)) {
          const at = match.index!;
          if (at > last) nodes.push({ type: "text", value: node.value.slice(last, at) });
          const [target, alias] = match[2].split("|", 2);
          const href = resolveLink(target, note.path, notes, assets);
          const label = alias || target;
          if (href && match[1] && /\.(png|jpe?g|gif|webp|avif)$/i.test(target)) {
            nodes.push({ type: "image", url: href, alt: label });
          } else if (href) nodes.push({ type: "link", url: href, children: [{ type: "text", value: label }] });
          else nodes.push({ type: "text", value: label });
          last = at + match[0].length;
        }
        if (!nodes.length) return;
        if (last < node.value.length) nodes.push({ type: "text", value: node.value.slice(last) });
        parent.children.splice(index, 1, ...nodes);
        return index + nodes.length;
      });
      visit(tree, "heading", node => {
        const text: string[] = [];
        visit(node, "text", child => { text.push(child.value); });
        node.data = { ...node.data, hProperties: { id: headingId(text.join("")) } };
      });
    };
  }
  function internal(href: string) {
    // Only links generated from the current vault inventory may address our app.
    if (notes.some(note => href.split("#")[0] === resolveLink(note.path, "root.md", notes, assets))
      || assets.some(file => href === assetHref(file))) return href;
    return resolveLink(href, note.path, notes, assets);
  }
  return <ReactMarkdown remarkPlugins={[remarkGfm, wikiLinks]} skipHtml
    components={{
      a: ({ href = "", children }) => {
        const external = safeExternal(href);
        const target = external ?? internal(href);
        return target ? <a href={target} target={external ? "_blank" : undefined} rel="noopener noreferrer" referrerPolicy="no-referrer">{children}</a> : <span>{children}</span>;
      },
      img: ({ src, alt }) => {
        const target = typeof src === "string" && !safeExternal(src) ? internal(src) : null;
        // Remote images can leak a private note's visit; never load them automatically.
        // eslint-disable-next-line @next/next/no-img-element
        return target ? <img src={target} alt={alt || "Note attachment"} loading="lazy" /> : <span>{alt || "External image omitted"}</span>;
      },
    }}>{note.body}</ReactMarkdown>;
}
