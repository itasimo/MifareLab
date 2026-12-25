/**
 * Builds the apps from the same core: `npm run build` for all, or `npm run build desktop`, `npm run build android`.
 * Checks come first and stop everything, so no app is made from a core that does not pass its tests.
 */
import { spawnSync } from 'node:child_process';

const STEPS = {
    desktop: ['desktop:build', '--no-bundle'],
    android: ['android:build'],
};
const args = process.argv.slice(2);
const wanted = args.length ? args : Object.keys(STEPS);
const unknown = wanted.find((name) => !Object.hasOwn(STEPS, name));
if (unknown) {
    console.error(`Unknown app "${unknown}": use ${Object.keys(STEPS).join(' or ')}`);
    process.exit(2);
}

function run(script, ...rest) {
    console.log(`\n> ${[script, ...rest].join(' ')}`);
    const { status } = spawnSync('npm', ['run', script, '--', ...rest], { stdio: 'inherit', shell: true });
    if (status !== 0) process.exit(status ?? 1);
}

run('check');
for (const name of wanted) run(...STEPS[name]);
