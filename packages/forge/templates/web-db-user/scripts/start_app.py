"""Start the application and show the URL the server actually bound (Windows/Python 3.11)."""
import os
from pathlib import Path
import queue
import re
import subprocess
import threading
import tkinter as tk
import webbrowser


def main():
    root = Path(__file__).resolve().parent.parent
    child = subprocess.Popen(['npm.cmd' if os.name == 'nt' else 'npm', 'run', 'dev'],
        cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        encoding='utf-8', errors='replace')
    messages = queue.Queue()
    def read_output():
        for line in child.stdout:
            print(line, end='', flush=True)
            match = re.search(r'Server running on (http://[^\s]+)', line)
            if match:
                messages.put(match.group(1))
        messages.put(None)
    threading.Thread(target=read_output, daemon=True).start()
    window = tk.Tk()
    window.title('应用启动')
    status = tk.StringVar(value='正在启动，请稍候…')
    tk.Label(window, textvariable=status, padx=30, pady=24).pack()
    button = tk.Button(window, text='打开应用', state='disabled', padx=20, pady=10)
    button.pack(pady=(0, 20))
    def poll():
        try:
            value = messages.get_nowait()
            if value is None:
                status.set('应用已停止，请查看终端中的错误信息。')
                button.configure(state='disabled')
            else:
                status.set('应用已启动：\n' + value)
                button.configure(state='normal', command=lambda: webbrowser.open(value))
        except queue.Empty:
            pass
        window.after(150, poll)
    window.after(150, poll)
    window.mainloop()
    try:
        child.wait()
    except KeyboardInterrupt:
        child.terminate()
        child.wait()


if __name__ == '__main__':
    main()
