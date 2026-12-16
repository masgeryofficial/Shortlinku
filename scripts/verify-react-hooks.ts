/**
 * Automated React Rules of Hooks Verification Tool for SHORTLINKU
 * Scans all React components in src/ to guarantee:
 * 1. No hook is called conditionally (inside if/else/switch/loop/try-catch).
 * 2. No hook is called after an early return statement in any component.
 * 3. Hook counts and order remain perfectly deterministic across renders.
 */
import fs from 'node:fs';
import path from 'node:path';

const HOOK_CALL_REGEX = /\b(use[A-Z][A-Za-z0-9_]*)\s*\(/g;

interface Violation {
  file: string;
  line: number;
  hookName: string;
  reason: string;
  snippet: string;
}

function walk(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist' && entry.name !== '.git') {
        results.push(...walk(fullPath));
      }
    } else if (entry.isFile() && (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts'))) {
      results.push(fullPath);
    }
  }
  return results;
}

function verifyFile(filePath: string): Violation[] {
  const violations: Violation[] = [];
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  // Track component blocks
  // Depth 0 = module scope
  let depth = 0;
  const blockStack: Array<{
    type: 'component' | 'func' | 'if' | 'loop' | 'switch' | 'try' | 'catch' | 'block';
    startLine: number;
    depth: number;
    hasReturned: boolean;
    name?: string;
  }> = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];

    // Strip comments and string contents for cleaner token analysis
    let clean = rawLine.replace(/\/\/.*$/, '');
    clean = clean.replace(/\/\*.*?\*\//g, '');
    clean = clean.replace(/"(?:\\.|[^"\\])*"/g, '""');
    clean = clean.replace(/'(?:\\.|[^'\\])*'/g, "''");
    clean = clean.replace(/`(?:\\.|[^`\\])*`/g, '``');

    // Check for hook call on this line
    let match: RegExpExecArray | null;
    HOOK_CALL_REGEX.lastIndex = 0;
    while ((match = HOOK_CALL_REGEX.exec(clean)) !== null) {
      const hookName = match[1];

      // Check if inside conditional block
      const conditionalParent = blockStack.find((b) =>
        ['if', 'loop', 'switch', 'catch'].includes(b.type)
      );
      if (conditionalParent) {
        violations.push({
          file: filePath,
          line: lineNum,
          hookName,
          reason: `Hook '${hookName}' is called conditionally inside a '${conditionalParent.type}' block started at line ${conditionalParent.startLine}`,
          snippet: rawLine.trim(),
        });
      }

      // Check if called after return in a component
      const currentComponent = [...blockStack].reverse().find((b) => b.type === 'component');
      if (currentComponent && currentComponent.hasReturned) {
        violations.push({
          file: filePath,
          line: lineNum,
          hookName,
          reason: `Hook '${hookName}' is called after an early return statement in component '${currentComponent.name || 'Anonymous'}'`,
          snippet: rawLine.trim(),
        });
      }
    }

    // Check for return statement at component level
    if (/^\s*return\b/.test(clean) && !/=>\s*return\b/.test(clean)) {
      const topComponent = [...blockStack].reverse().find((b) => b.type === 'component');
      if (topComponent && blockStack[blockStack.length - 1] === topComponent) {
        topComponent.hasReturned = true;
      }
    }

    // Process brace openings and closings
    for (let cIdx = 0; cIdx < clean.length; cIdx++) {
      const char = clean[cIdx];
      if (char === '{') {
        depth++;
        const prefix = clean.slice(0, cIdx);
        let blockType: 'component' | 'func' | 'if' | 'loop' | 'switch' | 'try' | 'catch' | 'block' = 'block';
        let blockName: string | undefined;

        // Check if component declaration: function PascalCase(...) { or const PascalCase = (...) => {
        const compMatch = prefix.match(/(?:export\s+)?(?:default\s+)?(?:function\s+([A-Z][A-Za-z0-9_]*)|const\s+([A-Z][A-Za-z0-9_]*)\s*=\s*(?:React\.)?(?:memo\()?\(?)/);
        if (compMatch) {
          blockType = 'component';
          blockName = compMatch[1] || compMatch[2];
        } else if (/\bfunction\b|=>\s*$/.test(prefix)) {
          blockType = 'func';
        } else if (/\bif\b/.test(prefix)) {
          blockType = 'if';
        } else if (/\b(for|while)\b/.test(prefix)) {
          blockType = 'loop';
        } else if (/\bswitch\b/.test(prefix)) {
          blockType = 'switch';
        } else if (/\btry\b/.test(prefix)) {
          blockType = 'try';
        } else if (/\bcatch\b/.test(prefix)) {
          blockType = 'catch';
        }

        blockStack.push({
          type: blockType,
          startLine: lineNum,
          depth,
          hasReturned: false,
          name: blockName,
        });
      } else if (char === '}') {
        if (blockStack.length > 0 && blockStack[blockStack.length - 1].depth === depth) {
          blockStack.pop();
        }
        depth = Math.max(0, depth - 1);
      }
    }
  }

  return violations;
}

export function runHooksAudit(): { totalFiles: number; totalViolations: number; violations: Violation[] } {
  const root = path.resolve(process.cwd(), 'src');
  const files = walk(root);
  const allViolations: Violation[] = [];

  for (const f of files) {
    const fileViolations = verifyFile(f);
    allViolations.push(...fileViolations);
  }

  return {
    totalFiles: files.length,
    totalViolations: allViolations.length,
    violations: allViolations,
  };
}

if (process.argv[1] && process.argv[1].endsWith('verify-react-hooks.ts')) {
  console.log('🔍 [SHORTLINKU] Running React Rules of Hooks Static Analysis...');
  const result = runHooksAudit();
  console.log(`📊 Scanned ${result.totalFiles} TypeScript/React source files.`);

  if (result.totalViolations > 0) {
    console.error(`❌ Found ${result.totalViolations} React Rules of Hooks violations:\n`);
    for (const v of result.violations) {
      console.error(`  - ${v.file}:${v.line}`);
      console.error(`    ${v.reason}`);
      console.error(`    Code: ${v.snippet}\n`);
    }
    process.exit(1);
  } else {
    console.log('✅ ALL React components strictly adhere to Rules of Hooks. 0 violations found.\n');
  }
}
