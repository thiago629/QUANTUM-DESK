import js from '@eslint/js'
import ts from 'typescript-eslint'
export default ts.config(js.configs.recommended, ts.configs.recommended, { rules: { '@typescript-eslint/no-explicit-any': 'error', eqeqeq: 'error', 'no-empty': ['error', { allowEmptyCatch: false }] } }, { files: ['src/main/engine/strategy.ts', 'tests/**'], rules: { 'no-new-func': 'off' } })
