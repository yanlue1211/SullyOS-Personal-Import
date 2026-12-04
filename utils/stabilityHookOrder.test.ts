import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
// Inspect the render body only: returns in event/effect callbacks are not component returns.
const files = ['components/PhoneShell.tsx','context/OSContext.tsx','components/os/StatusBar.tsx','components/os/CloudGenIndicator.tsx','components/os/CloudGenSheet.tsx','components/chat/TurnRevisionPanel.tsx','components/chat/TurnRevisionDialog.tsx'];
for (const path of files) it(`${path}: no render hooks after early returns`, () => {
    const file = ts.createSourceFile(path, readFileSync(path,'utf8'), ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    const errors: string[] = [];
    function inspect(body: ts.Block, name: string) {
        let returns = false;
        const visit = (node: ts.Node) => {
            if (ts.isFunctionLike(node)) return;
            if (ts.isReturnStatement(node)) returns = true;
            if (returns && ts.isCallExpression(node) && /^(React\.)?use[A-Z]/.test(node.expression.getText(file))) errors.push(`${name}: ${node.expression.getText(file)}`);
            ts.forEachChild(node,visit);
        };
        body.statements.forEach(visit);
    }
    function find(node: ts.Node) {
        if (ts.isVariableDeclaration(node) && /^[A-Z]/.test(node.name.getText(file)) && node.initializer && ts.isArrowFunction(node.initializer) && ts.isBlock(node.initializer.body)) inspect(node.initializer.body,node.name.getText(file));
        if (ts.isFunctionDeclaration(node) && node.name && /^[A-Z]/.test(node.name.text) && node.body) inspect(node.body,node.name.text);
        ts.forEachChild(node,find);
    }
    find(file); expect(errors).toEqual([]);
});
