# Browser verification asset family

This directory is the source for the optional `/setup verify` asset family.
It has no target-specific slots. The installed skill connects to an already-running browser over CDP and writes evidence only under the target project's `.scratch/verify/` directory.

`SLOTS.md` is a registration document and is not copied into target projects.

连接握手使用与会话调用相同的超时配置；握手超时或失败会关闭本次连接，成功后取消握手计时。验收用例必须包含至少一个执行步骤，空用例记为 `blocked` 并以退出码 `3` 结束，不生成通过证据。
