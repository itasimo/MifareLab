#!/usr/bin/env node
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { audit } from '@mifarelab/core/audit';
import { codeText, decompile } from '@mifarelab/core/decompile';
import { getCardKey } from '@mifarelab/core/dump';
import { FIELD_COLUMNS, describeAnalysis, fieldRows, sha256, toCsv } from '@mifarelab/core/export';
import { EXTENSIONS, parseDump } from '@mifarelab/core/formats';
import { LIBRARY } from '@mifarelab/core/library';
import { buildReport } from '@mifarelab/core/report';
import { analyze } from '@mifarelab/core/structure';
import { findTemplate, parseTemplate } from '@mifarelab/core/templates';
import { LANGUAGES, createTranslator } from '@mifarelab/ui/lang';

const HELP = `Usage: mifarelab <command> <files or folders...> [options]

Commands
  analyze   fields of each dump (json, csv or code)
  audit     weak points in how each card is set up (json, csv)
  report    one HTML report for each dump, in the --out folder

Options
  -f, --format <json|csv|code>   default: json
  -o, --out <path>               write here instead of the terminal
  -t, --template <file>          template to use (repeatable)
      --no-library               ignore the known formats that come with the app
  -l, --lang <it|en|de>          language of texts, default: en
  -h, --help

Dumps of the same card are compared with each other, in order of name.
Exit code: 0 fine, 1 some file could not be read, 2 wrong usage.`;

/** Files to read: those given, and in folders those with a known extension. */
async function collect(paths) {
    const files = [];
    for (const path of paths) {
        if (!(await stat(path)).isDirectory()) files.push(path);
        else for (const entry of await readdir(path, { withFileTypes: true, recursive: true })) if (entry.isFile() && EXTENSIONS.includes(entry.name.split('.').at(-1).toLowerCase())) files.push(join(entry.parentPath, entry.name));
    }
    return [...new Set(files)].sort();
}

async function main() {
    const { values, positionals: [command, ...paths] } = parseArgs({ allowPositionals: true, options: {
        format: { type: 'string', short: 'f', default: 'json' }, out: { type: 'string', short: 'o' }, template: { type: 'string', short: 't', multiple: true, default: [] }, 'no-library': { type: 'boolean' },
        lang: { type: 'string', short: 'l', default: 'en' }, help: { type: 'boolean', short: 'h' },
    } });
    if (values.help) return console.log(HELP);
    const formats = { analyze: ['json', 'csv', 'code'], audit: ['json', 'csv'], report: ['json'] }[command];
    if (!formats?.includes(values.format) || !paths.length || !Object.hasOwn(LANGUAGES, values.lang) || (command === 'report' && !values.out)) throw new TypeError('usage');
    const t = createTranslator(values.lang);
    const templates = await Promise.all(values.template.map(async (path) => parseTemplate(await readFile(path, 'utf8'))));
    const dumps = [];
    for (const path of await collect(paths)) {
        try {
            const bytes = new Uint8Array(await readFile(path));
            dumps.push({ ...parseDump(basename(path), bytes), path, file: bytes });
        } catch (error) {
            // A folder can hold text files that are not dumps: say so and go on.
            console.error(`${path}: ${t(`error.${error.code}`)}${error.detail ? ` (${error.detail})` : ''}`);
            process.exitCode = 1;
        }
    }
    const program = (dump) => analyze(dump, { siblings: dumps.filter((other) => getCardKey(other) === getCardKey(dump)), template: findTemplate(dump, templates) ?? (values['no-library'] ? null : findTemplate(dump, LIBRARY)) });
    const write = async (text) => {
        if (!values.out) return process.stdout.write(text);
        await mkdir(dirname(values.out), { recursive: true });
        return writeFile(values.out, text);
    };
    if (command === 'report') {
        await mkdir(values.out, { recursive: true });
        const used = new Set();
        for (const dump of dumps) {
            let name = `${dump.name}-report.html`;
            for (let i = 2; used.has(name); i++) name = `${dump.name}-${i}-report.html`;
            used.add(name);
            await writeFile(join(values.out, name), buildReport(t, dump, program(dump), { hash: await sha256(dump.file), date: new Date().toLocaleString(values.lang) }));
        }
        return console.log(`${dumps.length} → ${values.out}`);
    }
    if (command === 'audit') {
        const results = dumps.map((dump) => ({ file: dump.path, card: dump.card.name, findings: audit(dump).map(({ id, severity, sectors, vars }) => ({ id, severity, ...(sectors?.length && { sectors }), title: t(`audit.${id}.title`, vars), text: t(`audit.${id}.text`, vars) })) }));
        return write(values.format === 'json' ? `${JSON.stringify(results, null, 2)}\n` : toCsv([['file', 'severity', 'id', 'sectors', 'title'], ...results.flatMap(({ file, findings }) => findings.map(({ severity, id, sectors, title }) => [file, severity, id, sectors?.join(' '), title]))]));
    }
    if (values.format === 'code') return write(dumps.map((dump) => `${codeText(decompile(dump, program(dump)))}\n`).join('\n'));
    const results = dumps.map((dump) => ({ ...describeAnalysis(dump, program(dump)), file: dump.path }));
    return write(values.format === 'json' ? `${JSON.stringify(results, null, 2)}\n` : toCsv([FIELD_COLUMNS, ...results.flatMap(fieldRows)]));
}

main().catch((error) => {
    if (error instanceof TypeError) console.error(HELP);
    else console.error(error.message);
    process.exitCode = 2;
});
