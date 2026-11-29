import "../ui/styles.css";
import testSyntaxMd from "../../TEST_SYNTAX.md?raw";
import { renderMarkdownToHtml } from "../utils/markdown.ts";

interface WikiTab {
  id: string;
  label: string;
  markdown: string;
}

const WIKI_TABS: WikiTab[] = [
  { id: "womts", label: ".womts", markdown: testSyntaxMd },
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function mountWikiPage(root: HTMLElement): void {
  const baseUrl = import.meta.env.BASE_URL || "/pxt-microbit-wom-tester/";

  root.innerHTML = `
    <header class="topbar">
      <div class="topbar-title-row">
        <div class="topbar-brand">
          <h1 class="topbar-title">MakeCode micro:bit WoM Tester</h1>
          <a id="wiki-back-btn" class="btn btn-small nav-pill-link nav-pill-back" href="${baseUrl}">back</a>
        </div>
        <span class="topbar-status">Wiki</span>
      </div>
      <nav class="wiki-tabs" role="tablist" aria-label="Wiki pages">
        ${WIKI_TABS.map(
          (tab, idx) =>
            `<button type="button" role="tab" class="btn btn-small wiki-tab${idx === 0 ? " active" : ""}" data-tab-id="${escapeHtml(tab.id)}" aria-selected="${idx === 0 ? "true" : "false"}">${escapeHtml(tab.label)}</button>`,
        ).join("")}
      </nav>
    </header>

    <main class="wiki-layout">
      <article id="wiki-content" class="wiki-article markdown-body" role="tabpanel"></article>
      <aside id="wiki-toc" class="wiki-toc" aria-label="On this page"></aside>
    </main>
  `;

  const tabButtons = Array.from(root.querySelectorAll<HTMLButtonElement>(".wiki-tab"));
  const contentEl = root.querySelector<HTMLElement>("#wiki-content")!;
  const tocEl = root.querySelector<HTMLElement>("#wiki-toc")!;

  const buildToc = () => {
    const headings = Array.from(contentEl.querySelectorAll<HTMLHeadingElement>("h2[id]"));
    if (headings.length === 0) {
      tocEl.hidden = true;
      tocEl.innerHTML = "";
      return;
    }
    tocEl.hidden = false;
    tocEl.innerHTML = `
      <div class="wiki-toc-title">On this page</div>
      <ul class="wiki-toc-list">
        ${headings
          .map(
            (h) =>
              `<li><a href="#${escapeHtml(h.id)}">${escapeHtml(h.textContent ?? "")}</a></li>`,
          )
          .join("")}
      </ul>
    `;
  };

  let currentTabId = "";

  const selectTab = (tabId: string) => {
    const tab = WIKI_TABS.find((t) => t.id === tabId) ?? WIKI_TABS[0];
    if (!tab) return;
    currentTabId = tab.id;

    for (const btn of tabButtons) {
      const active = btn.dataset.tabId === tab.id;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    }

    contentEl.innerHTML = renderMarkdownToHtml(tab.markdown, { addHeadingIds: true });
    buildToc();
  };

  for (const btn of tabButtons) {
    btn.addEventListener("click", () => {
      const id = btn.dataset.tabId;
      if (id) {
        selectTab(id);
        window.history.replaceState(null, "", `#${id}`);
      }
    });
  }

  const syncFromHash = () => {
    const hashId = window.location.hash.replace(/^#/, "");
    if (!hashId) {
      if (!currentTabId) selectTab(WIKI_TABS[0].id);
      return;
    }
    const matchingTab = WIKI_TABS.find((t) => t.id === hashId);
    if (matchingTab) {
      selectTab(matchingTab.id);
      return;
    }
    if (!currentTabId) {
      selectTab(WIKI_TABS[0].id);
    }
    const targetHeading = contentEl.querySelector<HTMLElement>(`[id="${CSS.escape(hashId)}"]`);
    if (targetHeading) {
      targetHeading.scrollIntoView();
    }
  };

  syncFromHash();
  window.addEventListener("hashchange", syncFromHash);
}

const root = document.querySelector<HTMLDivElement>("#wiki-app");
if (!root) {
  throw new Error("Root #wiki-app element not found");
}

mountWikiPage(root);
