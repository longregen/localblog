const renderScript = await Deno.readTextFile("./public/render.js");

new Function(renderScript)();
export const render = (globalThis as any).render as {
  escapeHtml: (s: string) => string;
  layout: (title: string, body: string) => string;
  renderIndex: (posts: { slug: string; title: string; content_md: string }[]) => string;
  renderPost: (post: { title: string; content_md: string } | undefined) => { html: string; status: number };
  renderNewPostForm: () => string;
};
export default render
