// Loads a converter the way Zigbee2MQTT does: from a folder that holds nothing but a link to node_modules.
import {mkdtemp, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const NODE_MODULES = fileURLToPath(new URL('../node_modules', import.meta.url));

/**
 * @param {string} name the file's name, such as MX-SW4.mjs
 * @param {string} text what the file holds
 * @returns {Promise<object[]>} the definitions it exports
 */
export async function loadConverterText(name, text) {
  const folder = await mkdtemp(join(tmpdir(), 'maxsen-converter-'));
  try {
    // Windows needs a junction to link a folder without administrator rights.
    await symlink(NODE_MODULES, join(folder, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    const file = join(folder, name);
    await writeFile(file, text);
    const {default: exported} = await import(pathToFileURL(file).href);
    if (!exported) {
      throw new Error(`${name} has no default export. Export one definition or an array of definitions.`);
    }
    return Array.isArray(exported) ? exported : [exported];
  } finally {
    await rm(folder, {recursive: true, force: true});
  }
}
