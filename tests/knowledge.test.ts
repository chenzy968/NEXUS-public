import test from "node:test";
import assert from "node:assert/strict";
import {
  buildKnowledgeGraph,
  cosine,
  knowledgeMetaSchema,
  localVectorSimilarities,
  rankKnowledge,
} from "../src/shared/knowledge.ts";
import type { NoteDocument } from "../src/shared/domain.ts";
function note(id: string, path: string, content: string): NoteDocument {
  return {
    id,
    title: path.split("/").pop()!.replace(".md", ""),
    relativePath: path,
    content,
    frontmatter: "",
    updatedAt: "2026-11-15T00:00:00.000Z",
    excerpt: content.slice(0, 100),
  };
}
const docs = [
  note(
    "a",
    "偏好.md",
    "我喜欢安静学习。 [[复习]] [[复习|计划]]\n`[[快递]]`\n```md\n[[快递]]\n```",
  ),
  note("b", "复习.md", "考试前复习高数，巩固微积分。 [[偏好]]"),
  note("c", "快递.md", "取包裹、物流。"),
  note("d", "分类/计划.md", "[复习](../复习.md) [[偏好#标题]]"),
];
test("counts real Markdown links and distinct backlinks without counting code examples or its own statistics", () => {
  const graph = buildKnowledgeGraph(docs, {
    a: knowledgeMetaSchema.parse({ mentionCount: 5 }),
  });
  assert.equal(graph.nodes.find((node) => node.id === "b")?.references, 3);
  assert.equal(graph.nodes.find((node) => node.id === "b")?.backlinks, 2);
  assert.equal(graph.nodes.find((node) => node.id === "c")?.references, 0);
  assert.equal(graph.nodes.find((node) => node.id === "a")?.mentionCount, 5);
  assert.equal(
    graph.links.find((link) => link.source === "a" && link.target === "b")
      ?.count,
    2,
  );
});
test("retrieves a local vector seed and expands only the configured graph distance", () => {
  const graph = buildKnowledgeGraph(docs),
    scores = localVectorSimilarities(docs, "高数微积分");
  assert.ok((scores.get("b") ?? 0) > (scores.get("c") ?? 0));
  const direct = rankKnowledge(graph, new Map([["b", 0.8]]), 0, 0.8),
    expanded = rankKnowledge(graph, new Map([["b", 0.8]]), 1, 0.8);
  assert.deepEqual(
    direct.map((hit) => hit.id),
    ["b"],
  );
  assert.ok(expanded.some((hit) => hit.id === "a" && hit.hops === 1));
  assert.ok(!expanded.some((hit) => hit.id === "c"));
  assert.equal(rankKnowledge(graph, new Map([["b", 0.8]]), 2, 0.1).length, 1);
});
test("more references and mentions break equally relevant ties without retrieving unrelated popular notes", () => {
  const graph = buildKnowledgeGraph(docs, {
    a: knowledgeMetaSchema.parse({ mentionCount: 20 }),
  });
  const hits = rankKnowledge(
    graph,
    new Map([
      ["a", 0.5],
      ["c", 0.5],
    ]),
    0,
    0.8,
  );
  assert.equal(hits[0].id, "a");
  assert.equal(cosine([1, 0], [1, 1]), 1 / Math.sqrt(2));
  assert.equal(cosine([1], [1, 2]), 0);
});
test("resolves relative links but does not guess ambiguous basenames", () => {
  const graph = buildKnowledgeGraph([
    note("a", "甲/主题.md", ""),
    note("b", "乙/主题.md", ""),
    note("c", "入口.md", "[[主题]] [[甲/主题]]"),
  ]);
  assert.equal(graph.links.length, 1);
  assert.equal(graph.links[0].target, "a");
});
