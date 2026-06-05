import ts from 'typescript'
import { readFile } from 'node:fs/promises'

export interface ImportRecord {
  /** Absolute path of the file that contains the import */
  sourceFile: string
  /** The raw module specifier (e.g. './auth', 'fs', '../utils/index.js') */
  moduleSpecifier: string
  /** True when the specifier looks like a relative path */
  isRelative: boolean
}

/**
 * Parses a single source file and returns every static import/export it contains.
 * Dynamic `import()` expressions are also captured.
 */
export async function parseImports(filePath: string): Promise<ImportRecord[]> {
  const source = await readFile(filePath, 'utf8')

  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.Unknown, // handles .ts, .tsx, .js, .jsx
  )

  const records: ImportRecord[] = []

  function visit(node: ts.Node): void {
    // import "mod" / import x from "mod" / import { x } from "mod"
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      push(node.moduleSpecifier.text)
    }

    // export { x } from "mod"  /  export * from "mod"
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      push(node.moduleSpecifier.text)
    }

    // const x = require("mod")
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length > 0
    ) {
      const arg = node.arguments[0]
      if (arg && ts.isStringLiteral(arg)) {
        push(arg.text)
      }
    }

    // import("mod")
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0]
      if (arg && ts.isStringLiteral(arg)) {
        push(arg.text)
      }
    }

    ts.forEachChild(node, visit)
  }

  function push(specifier: string): void {
    records.push({
      sourceFile: filePath,
      moduleSpecifier: specifier,
      isRelative: specifier.startsWith('.'),
    })
  }

  visit(sourceFile)
  return records
}
