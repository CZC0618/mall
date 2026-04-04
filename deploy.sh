#!/bin/bash

# ============================================
# 优品商城 - 一键部署启动脚本
# 用法: chmod +x deploy.sh && ./deploy.sh
# ============================================

set -e

APP_NAME="ecommerce-shopping-mall"
APP_ENTRY="server.js"
PORT="${PORT:-3001}"

# 颜色输出
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

info()  { echo -e "${GREEN}[INFO]${NC} $1"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $1"; }
error() { echo -e "${RED}[ERROR]${NC} $1"; }

# 进入脚本所在目录（即项目根目录）
cd "$(dirname "$0")"
PROJECT_DIR=$(pwd)
info "项目目录: $PROJECT_DIR"

# 检查 Node.js
if ! command -v node &> /dev/null; then
    error "未检测到 Node.js，请先安装："
    echo "  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -"
    echo "  sudo apt install -y nodejs"
    exit 1
fi
info "Node.js 版本: $(node -v)"

# 检查关键文件
if [ ! -f "$APP_ENTRY" ]; then
    error "找不到 $APP_ENTRY，请确认当前目录是项目根目录"
    exit 1
fi

if [ ! -f "package.json" ]; then
    error "找不到 package.json"
    exit 1
fi

# 安装依赖（当前项目无外部依赖，但保留此步骤以备将来扩展）
if [ -f "package-lock.json" ] || [ -d "node_modules" ]; then
    info "安装/更新依赖..."
    npm install --production
else
    info "无外部依赖，跳过 npm install"
fi

# 检查端口是否被占用
if lsof -iTCP:"$PORT" -sTCP:LISTEN -t &> /dev/null; then
    warn "端口 $PORT 已被占用"
    EXISTING_PID=$(lsof -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | head -1)
    warn "占用进程 PID: $EXISTING_PID"
    read -p "是否终止该进程并重新启动？(y/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        kill "$EXISTING_PID" 2>/dev/null || true
        sleep 1
        info "已终止旧进程"
    else
        error "端口被占用，退出"
        exit 1
    fi
fi

# 优先使用 pm2 启动（后台常驻、自动重启、开机自启）
if command -v pm2 &> /dev/null; then
    info "使用 pm2 启动服务..."

    # 如果已有同名进程先停掉
    pm2 delete "$APP_NAME" 2>/dev/null || true

    pm2 start "$APP_ENTRY" --name "$APP_NAME"
    pm2 save

    info "设置开机自启（可能需要 sudo 权限）..."
    pm2 startup 2>/dev/null || warn "pm2 startup 需要手动执行上方提示的 sudo 命令"

    echo ""
    info "========== 启动完成 =========="
    info "前端 + 后端已启动（同一服务）"
    info "本地访问:  http://localhost:$PORT"
    info "公网访问:  http://你的公网IP:$PORT"
    echo ""
    pm2 status
else
    warn "未安装 pm2，使用 nohup 后台启动（建议安装 pm2: sudo npm install -g pm2）"

    nohup node "$APP_ENTRY" > app.log 2>&1 &
    APP_PID=$!

    sleep 2

    if kill -0 "$APP_PID" 2>/dev/null; then
        info "========== 启动完成 =========="
        info "前端 + 后端已启动（同一服务）"
        info "进程 PID: $APP_PID"
        info "本地访问:  http://localhost:$PORT"
        info "公网访问:  http://你的公网IP:$PORT"
        info "查看日志:  tail -f app.log"
        info "停止服务:  kill $APP_PID"
    else
        error "启动失败，请检查日志: cat app.log"
        exit 1
    fi
fi
