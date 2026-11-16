# 文件上传系统

## 1. 产品目标与范围
本产品旨在修复当前文件上传系统，实现实际的文件上传功能，解决因UI仅发送文件名（浏览器File API不暴露完整路径）导致服务器无法找到文件的问题。系统需支持通过Web界面上传一个或多个文件，并将文件内容摄入到语义内存中，同时保留现有基于路径的摄入端点供agent工具使用。

## 2. 用户、场景与交付形态
主要用户为通过Web界面操作文件上传的终端用户，以及通过API调用进行路径摄入的agent工具。交付形态为响应式Web应用，用户通过浏览器选择文件或文件夹，触发上传并查看结果。

## 3. 核心对象与关系
- **文件（File）**：用户通过Web界面上传的二进制数据，包含文件名和内容。
- **上传端点（/api/ingest/upload）**：接收multipart/form-data格式的文件上传请求。
- **存储路径（data/uploads/）**：上传文件持久化存储的目录，使用原始文件名保存。
- **摄入函数（ingest_file）**：对保存的文件执行摄入逻辑，生成chunks并存储到语义内存。
- **响应格式**：与现有POST /api/ingest相同的响应结构，包含存储路径等信息。

## 4. 端到端核心流程
1. 用户在Web界面选择文件或文件夹，触发handleFileUpload函数。
2. 前端使用FormData对象，通过formData.append添加每个文件，以POST方法发送到/api/ingest/upload，不手动设置Content-Type头（由浏览器自动设置boundary）。
3. 服务器接收multipart/form-data请求，使用FastAPI UploadFile类型处理上传文件。
4. 服务器将文件保存到data/uploads/目录，使用原始文件名；若文件已存在，则覆盖或添加数字后缀。
5. 服务器对保存的文件运行ingest_file()，参数user_initiated=True，生成chunks并存储到语义内存（逻辑与现有POST /api/ingest相同）。
6. 服务器返回与现有POST /api/ingest相同的响应格式，包含存储路径。
7. 前端更新响应处理逻辑，显示服务器返回的存储路径。

## 5. 功能模块
- **文件上传API**：新增POST /api/ingest/upload端点，接受multipart/form-data格式，支持一个或多个文件。
- **文件保存模块**：将上传文件保存到data/uploads/目录，处理文件名冲突（覆盖或添加数字后缀）。
- **文件摄入模块**：调用现有ingest_file()函数，参数user_initiated=True，将chunks存储到语义内存。
- **前端上传模块**：修改ui/script.js中的handleFileUpload函数，使用FormData发送文件字节到/api/ingest/upload。
- **文件夹上传支持**：遍历文件夹中的文件，逐个发送。
- **依赖管理**：确保requirements.txt中包含python-multipart依赖。

## 6. 状态、规则、权限与异常
- **文件存在规则**：若目标文件已存在，允许覆盖或添加数字后缀。
- **保留现有端点**：保留现有POST /api/ingest端点，用于基于路径的摄入（agent工具使用），不得删除。
- **禁止修改范围**：不修改tools/ingest.py、WebSocket协议、安全、内存或agent代码。
- **异常处理**：若上传失败或摄入失败，应返回适当的错误响应（具体错误处理未由用户明确，由Builder自主设计）。

## 7. 页面与信息架构
- **上传界面**：位于ui/script.js中，提供文件选择功能，支持多文件和文件夹选择。
- **响应显示**：上传成功后，UI显示服务器返回的存储路径。
- **页面布局**：具体布局和视觉设计未由用户约束，由Builder自主设计。

## 8. 非功能、体验与外部依赖
- **外部依赖**：需要python-multipart库支持FastAPI UploadFile。
- **性能、安全、可访问性**：未由用户约束，由Builder自主设计。

## 9. 验收场景与评测入口
- **编译验证**：py_compile server.py成功。
- **端点存在**：确认server.py中存在/api/ingest/upload端点。
- **前端实现**：确认script.js中handleFileUpload使用FormData。
- **目录创建**：确认data/uploads目录在启动时创建。
- **功能测试**：通过Web界面上传文件，验证文件保存到data/uploads/，摄入成功，响应包含存储路径。

---

**评测转译（仅用于评测交付，不属于用户新增业务诉求）**：
- EVAL-WEB-001：将原始需求Web化，提供响应式Web界面，支持文件上传和文件夹上传，展示存储路径。
- EVAL-AUTH-001：为评测提供测试账号（角色：普通用户），密码统一为EvalOnly!2026，用于访问上传界面。

## 评测交付协议（非业务需求）
以下账号仅用于确定性评测，不属于用户新增业务诉求。交付时必须预置账号与对应 mock 数据。

登录入口：`/login`

| 角色 | 登录标识 | 密码 | 预期落点 | 演示数据 |
|---|---|---|---|---|
| 评测用户 | `eval.role1@example.test` | `EvalOnly!2026` | `/dashboard` | 预置仅用于验收的 评测用户 mock 数据，覆盖本题核心流程；不含真实个人或生产数据 |

