# Trimming documentation

Ask what mistake a reader might make if a passage disappeared. Keep the shortest explanation that prevents it. For example, an agent can find the default HTTP port in the config parser. It might easily miss that omitting the config file enables direct signaling while omitting `[direct]` from an existing file disables it.

1. **Identify the reader and task.** A developer building from source needs different instructions from someone running an extracted archive. Keep each guide usable where its reader encounters it.
2. **Choose one home for each fact.** Keep shared wire contracts where both implementations can reference them. Preserve status codes, units, timeouts, and distinctions such as unknown versus unavailable. Keep diagrams that clarify direction or ownership. Put local implementation rationale beside the code.
3. **Cut repetition.** Remove file tours, API inventories, copied defaults, superseded design briefs, and prose that walks through a diagram arrow by arrow. Preserve non-obvious setup steps, hardware workarounds, and the reasons behind pending design decisions.
4. **Preserve the handoff.** Keep owners, constraints, partial results, and open questions in [STATUS.json](../STATUS.json) while they guide ongoing work. Move a brief outcome to [WORK-DONE.md](../WORK-DONE.md) when that work finishes.
5. **Check what consumes the file.** Use `git grep -n -F 'old-name.md'` to find links, packaging inputs, and generators. Check relative links and heading anchors after editing. If a script copies or regenerates the document, verify its output. Preserve license notices and asset provenance.
