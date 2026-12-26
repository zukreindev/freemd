import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build, loadNuxt } from 'nuxt';

const OUTPUT = 'src-tauri/THIRD-PARTY-NOTICES.txt';
const FONTS = 'app/assets/fonts';
const LOADER_LICENSE = 'src-tauri/licenses/webview2.txt';
const LICENSE_FILE = /^(?:licen[cs]e|copying|copyright|notice|unlicense)/i;
const PACKAGE_FOLDER = /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/;
const RULE = '='.repeat(80);

const run = (command, args) =>
    execFileSync(command, args, { encoding: 'utf8', maxBuffer: 2 ** 28, stdio: 'pipe' });

const readText = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim();

const readLicenses = (folder, license) => {
    const names = readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
        .map(({ name }) => name);
    // where the choice is free, the short text with the copyright line is enough
    const isMitChosen = / OR |\//.test(license) && names.some((name) => /mit/i.test(name));
    const chosen = isMitChosen ? names.filter((name) => !/apache/i.test(name)) : names;

    return chosen.map((name) => readText(join(folder, name))).join('\n\n');
};

const readFonts = () =>
    readdirSync(FONTS)
        .filter((name) => LICENSE_FILE.test(name))
        .map((name) => ({ title: name, text: readText(join(FONTS, name)) }));

// what the bundler really puts into the page, not everything that is installed
const readPagePackages = async () => {
    const folders = new Set();
    const collector = {
        name: 'collect-packages',
        generateBundle: (_options, bundle) => {
            const modules = Object.values(bundle).flatMap((chunk) =>
                Object.entries(chunk.modules ?? {}),
            );

            for (const [id, { renderedLength }] of modules) {
                const folder = renderedLength && id.replace('\0', '').match(PACKAGE_FOLDER)?.[0];

                if (folder) folders.add(folder);
            }
        },
    };
    const nuxt = await loadNuxt({ overrides: { vite: { plugins: [collector] } } });

    await build(nuxt);
    await nuxt.close();

    return [...folders].map((folder) => {
        const { name, version, license } = JSON.parse(readText(join(folder, 'package.json')));

        return { title: `${name} ${version} (${license})`, text: readLicenses(folder, license) };
    });
};

const readCrates = () => {
    const manifest = ['--manifest-path', 'src-tauri/Cargo.toml'];
    const target = 'x86_64-pc-windows-msvc';
    const metadata = run('cargo', ['metadata', '--format-version=1', ...manifest]);
    const edges = ['--edges=normal,no-proc-macro', `--target=${target}`];
    const tree = run('cargo', ['tree', ...manifest, ...edges, '--prefix=none', '--format={p}']);
    const shipped = new Set(tree.split('\n').map((line) => line.split(' ', 2).join(' ')));
    const crates = JSON.parse(metadata).packages.map((crate) => ({
        ...crate,
        text: readLicenses(dirname(crate.manifest_path), crate.license ?? ''),
    }));
    const sysroot = run('rustc', ['--print=sysroot']).trim();
    const mitText = readText(join(sysroot, 'share/doc/rust/licenses/MIT.txt'))
        // a template line, the packages without a file do not name anyone
        .replace(/^Copyright .*\n+/m, '');

    // some crates leave the file to another crate of the same repository
    const findText = ({ text, repository, license }) =>
        text ||
        crates.find((crate) => crate.text && crate.repository === repository)?.text ||
        (license === 'MIT' && mitText);

    const notices = crates
        .filter(({ name, version, source }) => source && shipped.has(`${name} v${version}`))
        .map((crate) => ({
            title: `${crate.name} ${crate.version} (${crate.license}) ${crate.repository}`,
            text: findText(crate),
        }));

    return [
        {
            title: 'Rust standard library (MIT OR Apache-2.0) https://github.com/rust-lang/rust',
            text: mitText,
        },
        ...notices,
    ];
};

const groupByText = (items) => {
    const groups = Map.groupBy(
        items.toSorted((a, b) => a.title.localeCompare(b.title, 'en')),
        ({ text }) => text,
    );

    return [...groups].map(([text, group]) =>
        [RULE, ...group.map(({ title }) => title), RULE, '', text, ''].join('\n'),
    );
};

const grammars = run('cargo', [
    ...['run', '--quiet', '--manifest-path', 'src-tauri/Cargo.toml'],
    ...['--example', 'grammar_notices'],
]);
// webview2-com-sys brings the loader along, but not its licence
const loader = {
    title: 'WebView2 Loader (BSD-3-Clause) https://www.nuget.org/packages/Microsoft.Web.WebView2',
    text: readText(LOADER_LICENSE),
};
const items = [...readFonts(), ...(await readPagePackages()), ...readCrates(), loader];

for (const { title, text } of items) if (!text) console.warn(`no licence text: ${title}`);

writeFileSync(
    OUTPUT,
    [
        'FreeMD aşağıdaki üçüncü taraf yazılımları, yazı tiplerini ve dil tanımlarını içerir.\n',
        ...groupByText(items),
        `${RULE}\nsyntect ve two-face dil tanımları\n${RULE}\n`,
        `${grammars.replaceAll('\r\n', '\n').trim()}\n`,
    ].join('\n'),
);
