import * as monaco from 'monaco-editor/editor/editor.api'
import 'monaco-editor/languages/definitions/javascript/register'
import 'monaco-editor/features/suggest/register'
import 'monaco-editor/features/find/register'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker&inline'
import { useEffect, useRef, type ReactNode } from 'react'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }
monaco.editor.defineTheme('obsidian', { base: 'vs-dark', inherit: true, rules: [], colors: { 'editor.background': '#0c1018', 'editorGutter.background': '#0c1018', 'editor.lineHighlightBackground': '#141b29' } })
const API: [string, string][] = [['close(n)', 'Cierre de hace n velas'], ['open(n)', 'Apertura'], ['high(n)', 'Máximo'], ['low(n)', 'Mínimo'], ['volume(n)', 'Volumen'], ['ema(p, n)', 'Media exponencial'], ['sma(p, n)', 'Media simple'], ['rsi(p, n)', 'RSI'], ['atr(p, n)', 'Rango medio verdadero'], ['adx(p, n)', 'Fuerza de tendencia'], ['macdHist(n)', 'Histograma MACD'], ['bbUpper(p, d, n)', 'Banda superior'], ['bbLower(p, d, n)', 'Banda inferior'], ['vwap(n)', 'VWAP del día UTC'], ['highest(p, n)', 'Máximo de las p velas previas'], ['lowest(p, n)', 'Mínimo de las p velas previas'], ['relVol(p, n)', 'Volumen relativo'], ['index()', 'Número de vela'], ['time(n)', 'Hora de apertura en ms']]
monaco.languages.registerCompletionItemProvider('javascript', { triggerCharacters: ['.'], provideCompletionItems: (m, p) => {
  if (!m.getLineContent(p.lineNumber).slice(0, p.column - 1).match(/ctx\.\w*$/)) return { suggestions: [] }; const w = m.getWordUntilPosition(p)
  return { suggestions: API.map(([k, d]) => { const n = k.split('(')[0]; return { label: k, documentation: d, detail: d, kind: monaco.languages.CompletionItemKind.Function, insertText: `${n}($1)`, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, range: { startLineNumber: p.lineNumber, endLineNumber: p.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn } } }) }
} })
export function Editor({ value, onChange }: { value: string; onChange: (v: string) => void }): ReactNode {
  const el = useRef<HTMLDivElement>(null); const ed = useRef<monaco.editor.IStandaloneCodeEditor | null>(null); const cb = useRef(onChange); cb.current = onChange
  useEffect(() => { if (!el.current) return; const e = monaco.editor.create(el.current, { value, language: 'javascript', theme: 'obsidian', minimap: { enabled: false }, fontSize: 13, automaticLayout: true, scrollBeyondLastLine: false, tabSize: 2, ariaLabel: 'Código de la estrategia' }); ed.current = e; const d = e.onDidChangeModelContent(() => cb.current(e.getValue())); return () => { d.dispose(); e.getModel()?.dispose(); e.dispose() } }, [])
  useEffect(() => { if (ed.current && ed.current.getValue() !== value) ed.current.setValue(value) }, [value]); return <div ref={el} className="h-full w-full" />
}
