<script setup lang="ts">
import { ref, watch } from 'vue'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import type { DocBlameLine } from '../services/doc'

const props = defineProps<{
  content: string
  showGitInfo?: boolean
  blameLines?: DocBlameLine[]
}>()

const html = ref('')
const blocks = ref<Array<{ html: string; startLine: number; endLine: number; blame?: DocBlameLine }>>([])

function render(md: string) {
  const parsed = marked.parse(md, { async: false })
  html.value = DOMPurify.sanitize(parsed)
  blocks.value = buildBlocks(md)
}

function renderFragment(md: string): string {
  const parsed = marked.parse(md, { async: false })
  return DOMPurify.sanitize(parsed)
}

function blameForRange(startLine: number, endLine: number): DocBlameLine | undefined {
  const lines = props.blameLines ?? []
  return lines.find((line) =>
    line.line >= startLine && line.line <= endLine && line.content.trim().length > 0,
  ) ?? lines.find((line) => line.line >= startLine && line.line <= endLine)
}

function buildBlocks(md: string): Array<{ html: string; startLine: number; endLine: number; blame?: DocBlameLine }> {
  const tokens = marked.lexer(md)
  const result: Array<{ html: string; startLine: number; endLine: number; blame?: DocBlameLine }> = []
  let line = 1

  for (const token of tokens) {
    const raw = token.raw
    const lineCount = Math.max(1, raw.split('\n').length - (raw.endsWith('\n') ? 1 : 0))
    const startLine = line
    const endLine = line + lineCount - 1
    result.push({
      html: renderFragment(raw),
      startLine,
      endLine,
      blame: blameForRange(startLine, endLine),
    })
    line = endLine + 1
  }

  return result
}

function blameTitle(blame?: DocBlameLine): string {
  if (!blame) return 'No git info'
  const when = blame.time ? new Date(blame.time).toLocaleString() : 'working tree'
  return `${blame.author} · ${when}\n${blame.shortSha} · ${blame.message}`
}

render(props.content)
watch(() => [props.content, props.blameLines], () => render(props.content), { deep: true })
</script>

<template>
  <article v-if="showGitInfo" class="markdown-body blame-body">
    <section
      v-for="block in blocks"
      :key="`${block.startLine}-${block.endLine}`"
      class="blame-block"
    >
      <div class="blame-content" v-html="block.html" />
      <div class="blame-chip" :title="blameTitle(block.blame)">
        <span>{{ block.blame?.shortSha ?? 'n/a' }}</span>
        <strong>{{ block.blame?.author ?? 'Unknown' }}</strong>
      </div>
    </section>
  </article>
  <article v-else class="markdown-body" v-html="html" />
</template>

<style scoped>
.markdown-body {
  max-width: 920px;
  margin: 0 auto;
  padding: 48px clamp(20px, 4vw, 40px) 80px;
  font-size: 16px;
  line-height: 1.8;
  color: var(--text-primary);
  overflow-wrap: break-word;
}

.markdown-body :deep(h1) {
  font-size: 34px;
  line-height: 1.25;
  border-bottom: 1px solid var(--border);
  padding-bottom: 16px;
  margin: 0 0 32px;
  color: var(--text-heading);
  letter-spacing: -0.02em;
}

.markdown-body :deep(h2) {
  font-size: 24px;
  line-height: 1.35;
  margin: 48px 0 16px;
  color: var(--text-heading);
  letter-spacing: -0.01em;
}

.markdown-body :deep(h3) {
  font-size: 19px;
  line-height: 1.45;
  margin: 32px 0 12px;
  color: var(--text-heading);
}

.markdown-body :deep(p) {
  margin: 12px 0;
}

.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  margin: 12px 0 20px;
  padding-left: 1.6em;
}

.markdown-body :deep(li) {
  margin: 5px 0;
  padding-left: 0.25em;
}

.markdown-body :deep(li::marker) {
  color: var(--text-secondary);
}

.markdown-body :deep(pre) {
  background: var(--bg-code);
  margin: 18px 0 22px;
  padding: 18px 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow-x: auto;
  line-height: 1.65;
}

.markdown-body :deep(code) {
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: 0.88em;
}

.markdown-body :deep(:not(pre) > code) {
  background: var(--bg-code-inline);
  padding: 0.15em 0.42em;
  border-radius: var(--radius-control);
  color: var(--text-heading);
}

.markdown-body :deep(table) {
  display: block;
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  margin: 20px 0 28px;
  font-size: 14px;
}

.markdown-body :deep(th),
.markdown-body :deep(td) {
  border: 1px solid var(--border-strong);
  padding: 10px 14px;
  text-align: left;
  vertical-align: top;
}

.markdown-body :deep(th) {
  background: var(--bg-code);
  font-weight: 600;
  color: var(--text-heading);
}

.markdown-body :deep(blockquote) {
  border-left: 3px solid var(--accent);
  background: var(--bg-surface-alt);
  padding: 12px 18px;
  color: var(--text-secondary);
  margin: 20px 0;
  border-radius: 0 var(--radius-card) var(--radius-card) 0;
}

.markdown-body :deep(blockquote > :first-child) {
  margin-top: 0;
}

.markdown-body :deep(blockquote > :last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(hr) {
  height: 1px;
  margin: 40px 0;
  border: 0;
  background: var(--border);
}

.markdown-body :deep(a) {
  color: var(--accent);
  text-decoration: none;
}

.markdown-body :deep(a:hover) {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.markdown-body :deep(strong) {
  color: var(--text-heading);
}

.blame-body {
  max-width: clamp(860px, 85vw, 1280px);
}

.blame-block {
  display: grid;
  grid-template-columns: minmax(0, 1fr) min(172px, 20%);
  gap: 18px;
  align-items: start;
  border-radius: var(--radius-card);
  padding: 2px 0;
}

.blame-block:hover {
  background: var(--bg-surface-alt);
}

.blame-content {
  min-width: 0;
}

.blame-chip {
  position: sticky;
  top: 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 8px;
  padding: 6px 8px;
  border-left: 2px solid var(--border-strong);
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 1.25;
  cursor: default;
}

.blame-chip span {
  color: var(--accent);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.blame-chip strong {
  color: var(--text-primary);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 920px) {
  .markdown-body {
    padding-top: 32px;
    font-size: 15px;
  }

  .markdown-body :deep(h1) {
    font-size: 29px;
  }

  .markdown-body :deep(h2) {
    margin-top: 38px;
    font-size: 22px;
  }

  .blame-block {
    grid-template-columns: 1fr;
    gap: 2px;
  }

  .blame-chip {
    position: static;
    flex-direction: row;
    gap: 8px;
    margin: -4px 0 10px;
  }
}
</style>
