// 把预览地址交给用户的浏览器，不等谁去点。
//
// `preview` 一直只**打印**地址：交出去的 JSON 里有 URL，然后由读它的人复制、粘贴、回车。
// 问的那句话是「预览的时候能不能直接把浏览器打开，不需要用户点击」。能——三个桌面平台
// 各有一个「用默认程序打开这个 URL」的命令，它们都不阻塞、不需要窗口句柄，起了就走。
//
// 这一步**永远不能让 preview 失败**：服务器已经起来了，地址已经是对的，打不开浏览器只是
// 少一次自动跳转，不是缺陷。所以这里不抛，只在返回体里说清打开了没有、为什么没有。
// 没有显示器的机器（CI、ssh 进的 Linux 盒子）是最常见的「没有」：`xdg-open` 在那儿会挂在
// 一个不存在的桌面会话上或直接报错，先看 DISPLAY 比事后收错误便宜。
import { spawn as spawnProcess } from 'node:child_process';

/** Per platform, the "open this URL with the default handler" launcher. */
export function launcherFor(url, platform = process.platform) {
  switch (platform) {
    case 'darwin': return { file: 'open', args: [url] };
    // `start` is a cmd builtin; the empty string is the window title it would otherwise
    // read the URL as.
    case 'win32': return { file: 'cmd', args: ['/c', 'start', '', url] };
    default: return { file: 'xdg-open', args: [url] };
  }
}

/** Whether a graphical session is reachable — the only precondition a launcher has. */
export function hasDisplay(platform = process.platform, env = process.env) {
  if (platform === 'darwin' || platform === 'win32') return true;
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
}

/**
 * Open `url` in the user's default browser, detached, without waiting for anything.
 *
 * @returns {Promise<{ opened: boolean, via?: string, reason?: string }>}
 */
export async function openInBrowser(url, {
  platform = process.platform,
  env = process.env,
  spawn = spawnProcess,
} = {}) {
  if (!/^https?:\/\//u.test(String(url ?? ''))) {
    return { opened: false, reason: `not an http(s) URL: ${url}` };
  }
  if (env.NOCODE_NO_OPEN === '1') {
    return { opened: false, reason: 'NOCODE_NO_OPEN=1 is set' };
  }
  if (!hasDisplay(platform, env)) {
    return {
      opened: false,
      reason: 'no graphical session here (DISPLAY/WAYLAND_DISPLAY unset), so there is no browser to open it in',
    };
  }
  const { file, args } = launcherFor(url, platform);
  return new Promise(resolve => {
    let settled = false;
    const done = result => { if (!settled) { settled = true; resolve(result); } };
    try {
      const child = spawn(file, args, { detached: true, stdio: 'ignore', env });
      child.on?.('error', error => done({ opened: false, reason: `${file} failed to start: ${error.message}` }));
      // A launcher that exits nonzero right away had no handler for the URL; one that
      // simply returns (or keeps running, as `open` on macOS may) has handed it over.
      child.on?.('exit', code => done(code === 0 || code === null
        ? { opened: true, via: file }
        : { opened: false, reason: `${file} exited ${code}` }));
      child.unref?.();
      // Don't hold the command open on a launcher that never exits.
      setTimeout(() => done({ opened: true, via: file }), 1500).unref?.();
    } catch (error) {
      done({ opened: false, reason: `${file} failed to start: ${error.message}` });
    }
  });
}
