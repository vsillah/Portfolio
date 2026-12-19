import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { dirname } from 'node:path'
import { privateDirectory } from '../lib/social-calendar-role-transport'

export function readRoleSigner(path: string) {
  privateDirectory(dirname(path))
  if (realpathSync(path) !== path) throw Error()
  const file = lstatSync(path)
  if (!file.isFile() || file.uid !== process.getuid?.() || file.nlink !== 1
    || (file.mode & 0o177) || !file.size || file.size > 4096) throw Error()
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const opened = fstatSync(fd)
    if (opened.ino !== file.ino || opened.dev !== file.dev || opened.uid !== file.uid
      || opened.mode !== file.mode || opened.nlink !== 1 || opened.size !== file.size) throw Error()
    return readFileSync(fd, 'utf8')
  } finally { closeSync(fd) }
}
