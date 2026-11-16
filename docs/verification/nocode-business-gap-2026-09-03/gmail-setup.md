# Gmail 接入

应用的 `.env` 已准备好 Gmail 服务器参数。只需在本地填写：

```dotenv
PIONEER_SMTP_HOST=smtp.gmail.com
PIONEER_SMTP_PORT=465
PIONEER_SMTP_SECURE=true
PIONEER_SMTP_USER=你的完整Gmail地址
PIONEER_SMTP_PASSWORD=应用专用密码
PIONEER_SMTP_FROM=你的完整Gmail地址
```

Google 应用专用密码需要先开启两步验证。请在本地配置中输入，不要放进聊天、源码或评分报告。参见 [Google 应用专用密码说明](https://support.google.com/mail/answer/185833?hl=zh-Hans) 和 [Google SMTP 参数说明](https://support.google.com/a/answer/176600?hl=zh-Hans)。

保存后需要重启应用服务。随后选择你明确指定的测试收件人验证实际送达；目前没有发送真实邮件。配置为空或发送失败时，应用保留失败状态，不显示已送达。WhatsApp 不使用 Gmail，需要单独配置。
