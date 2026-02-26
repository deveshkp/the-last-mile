#!/bin/bash
set -e

echo "🚀 Deploying Pipeline QA stack..."
echo ""

# Check if .env.production exists
if [ ! -f .env.production ]; then
    echo "⚠️  No .env.production file found."
    echo "📝 Please create .env.production with your configuration."
    exit 1
fi

# Stop any running dev services first
echo "🛑 Stopping development services..."
docker-compose down 2>/dev/null || true

# Stop existing production containers
echo "🛑 Stopping existing production containers..."
docker-compose -f docker-compose.prod.yml down

# Start services
echo "🚀 Starting production services..."
docker-compose -f docker-compose.prod.yml --env-file .env.production up -d --build

# Wait for services to be healthy
echo ""
echo "⏳ Waiting for services to be ready..."
sleep 15

# Check MySQL health
echo "🔍 Checking MySQL..."
docker-compose -f docker-compose.prod.yml exec -T mysql mysqladmin ping -h localhost -u root -ppassword || {
    echo "❌ MySQL is not ready"
    exit 1
}

# Run database migrations
echo "📊 Running database migrations..."
docker-compose -f docker-compose.prod.yml exec -T app sh -c "cd /app && pnpm run db:push" || {
    echo "⚠️  Migration failed, but services are running"
}

echo ""
echo "✅ Deployment complete!"
echo ""
echo "📊 Service Status:"
docker-compose -f docker-compose.prod.yml ps
echo ""
echo "🌐 Application: http://localhost:3001"
echo "🗄️  MySQL: localhost:3307"
echo ""
echo "📝 Useful commands:"
echo "  - View logs: ./docker-logs.sh"
echo "  - Stop services: docker-compose -f docker-compose.prod.yml down"
echo "  - Clean DB: ./clean-db.sh"
