#!/bin/bash

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-$(pwd)}"
BUILD_DIR="${BUILD_DIR:?BUILD_DIR is required}"
SOURCE_DB_DIR="$PROJECT_DIR/db"
SOURCE_DB_PATH="$SOURCE_DB_DIR/custom.db"
TARGET_DB_DIR="$BUILD_DIR/db"
TARGET_DB_PATH="$TARGET_DB_DIR/custom.db"

mkdir -p "$TARGET_DB_DIR"

# If Prisma schema is configured for MySQL (or DATABASE_URL is mysql://), push against DATABASE_URL directly
SCHEMA_PROVIDER=$(grep -E 'provider\s*=\s*"' "$PROJECT_DIR/prisma/schema.prisma" | head -n1 | sed -E 's/.*"([^"]+)".*/\1/' || true)

if [ "$SCHEMA_PROVIDER" = "mysql" ] || [[ "${DATABASE_URL:-}" == mysql://* ]]; then
    echo "🗄️  Detected MySQL Prisma provider; skipping SQLite file copy."
    if [ -n "${DATABASE_URL:-}" ]; then
        echo "🗄️  Syncing MySQL schema via prisma db push..."
        (
            cd "$PROJECT_DIR"
            if command -v bun >/dev/null 2>&1; then
                bun run db:push
            else
                npm run db:push
            fi
        )
    else
        echo "ℹ️  DATABASE_URL not set at build time; run 'npm run db:push' at runtime against MySQL."
    fi
    exit 0
fi

if [ -f "$SOURCE_DB_PATH" ]; then
    echo "🗄️  复制 Preview 数据库到构建产物..."
    cp -a "$SOURCE_DB_DIR/." "$TARGET_DB_DIR/"
else
    echo "ℹ️  未找到 Preview 数据库 db/custom.db，将初始化空的生产数据库"
fi

echo "🗄️  同步构建产物中的数据库结构..."
(
    cd "$PROJECT_DIR"
    if command -v bun >/dev/null 2>&1; then
        DATABASE_URL="file:$TARGET_DB_PATH" bun run db:push
    else
        DATABASE_URL="file:$TARGET_DB_PATH" npm run db:push
    fi
)

if [ ! -f "$TARGET_DB_PATH" ]; then
    echo "❌ 数据库初始化命令执行成功，但未生成 $TARGET_DB_PATH"
    exit 1
fi

echo "✅ 构建产物数据库已准备完成"
ls -lah "$TARGET_DB_DIR"
