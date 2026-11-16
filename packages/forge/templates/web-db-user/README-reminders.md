# 提醒邮件与 Windows 运行指南

该产品使用 Node.js 服务、SQLite 数据库和可选 Python 提醒调度器。真实邮件通过 SMTP 发送；缺少配置或认证失败会记录失败，不会显示发送成功。演示登录账号只供非生产验收。

## Windows 设置

1. 安装 Node.js 22 或更新版本，以及 Python 3.11。安装 Python 时勾选“Add python.exe to PATH”。
2. 在应用目录打开 PowerShell，执行 `npm install` 安装声明的依赖，然后执行 `py -3.11 -m venv .venv`。
3. 激活环境：`.\.venv\Scripts\Activate.ps1`，执行 `python -m pip install -r scripts/requirements-reminders.txt`。
4. 在项目根目录创建 `.env`，写入下面的配置。真实密码只保存在本机 `.env` 或应用设置中，不要提交到版本库。

```dotenv
PORT=4450
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM=
SMTP_TO=
SCHEDULER_IDENTIFIER=
SCHEDULER_PASSCODE=
MANUS_SCHEDULER_PYTHON=.venv/Scripts/python.exe
APP_URL=http://localhost:4450
TZ=Asia/Shanghai
```

5. 使用 Gmail 时先为账户启用两步验证，创建一个应用密码；SMTP_PASSWORD 使用应用密码，不是普通登录密码。SMTP_USER 与 SMTP_FROM 填写邮箱，SMTP_TO 填写接收邮箱。
6. 执行 `python scripts/start_app.py`，启动窗口会显示服务实际绑定的 URL；点击“打开应用”，并在 `/login` 登录。也可用 `npm run dev` 从终端启动。服务端口被占用时停止占用服务或修改 PORT；不要打开另一应用的旧地址。
7. 在设置页填写并保存 SMTP 配置、默认提醒天数、超支阈值及 IANA 时区（如 Asia/Shanghai），点击“发送测试邮件”。确认页面成功提示以及提醒历史中的“已发送”。无凭证、错误应用密码或网络超时必须得到失败提示。
8. 当应用启动且 MANUS_SCHEDULER_PYTHON 已配置时，APScheduler 每 60 秒执行一次检查。没有 Python 调度器时，Node.js 内置检查仍每 60 秒运行；两者共享发送去重机制。

## Windows 任务计划程序

可用任务计划替代常驻 Python 调度器。新建基本任务，操作选择“启动程序”：程序设为 `.venv\Scripts\python.exe` 的完整路径，参数为 `scripts\reminder_scheduler.py --once`，“起始于”设为应用目录。APP_URL、SCHEDULER_IDENTIFIER、SCHEDULER_PASSCODE 可保存在应用根目录 `.env` 或作为环境变量提供；应用服务必须处于运行状态。脚本从配置环境认证后检查提醒，失败会以非零退出码结束。不要把密码写到参数、URL 或截图中。

## 常见问题

- 认证失败：检查 Gmail 两步验证、应用密码是否仍有效，以及发送邮箱是否匹配。更新配置后重试失败提醒。
- 连接超时：确认 SMTP 主机、端口与防火墙策略。587 使用 STARTTLS，465 应启用 SMTP_SECURE=true。
- 未发到邮箱：先检查提醒历史及发件箱实际适配器和错误，不以保存配置成功代替发送成功。再检查垃圾邮箱与收件地址。
- 同一账单到期日期只入队一次；失败后按退避重试。重复账单每次新的到期日产生新的去重标识。
- 月初支付状态重置保留计划账单，不会删除账单。
- SQLite 数据目录需要持久保存。重装依赖不会清空业务数据。
