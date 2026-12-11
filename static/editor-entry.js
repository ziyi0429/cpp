import { basicSetup, EditorView } from "codemirror";
import { cpp } from "@codemirror/lang-cpp";

export function createCppEditor(parent, doc) {
  return new EditorView({
    doc,
    extensions: [
      basicSetup,
      cpp(),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        "aria-label": "源代码",
        spellcheck: "false"
      }),
      EditorView.theme({
        "&": {
          height: "460px",
          fontSize: "14px"
        },
        ".cm-scroller": {
          overflow: "auto",
          fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace"
        },
        ".cm-matchingBracket": {
          backgroundColor: "rgba(88, 166, 255, 0.28)",
          outline: "1px solid #58a6ff",
          color: "#ffffff"
        },
        ".cm-nonmatchingBracket": {
          backgroundColor: "rgba(248, 81, 73, 0.28)",
          outline: "1px solid #f85149"
        }
      })
    ],
    parent
  });
}
