#!/usr/bin/env bash
# 用法: bash grade.sh <执行方的工作目录>   把隐藏测试拷进去跑,打印通过 / 失败数。
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; W="${1:?work dir}"
cp "$HERE/hidden/HiddenTests.cs" "$W/Loot.Tests/HiddenTests.cs"
cd "$W/Loot.Tests" && dotnet test --nologo -v q 2>&1 | grep -E "error CS|Passed!|Failed!|\[FAIL\]|Total tests|Passed:|Failed:" | cut -c1-220 | head -40
