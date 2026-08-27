const app = require('./app');
const prisma = require('./config/db');
const http = require('http');
const { initSocket } = require('./socket');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    // Test database connection
    await prisma.$connect();
    console.log('✅ Database connected successfully');

    const server = http.createServer(app);

    // Initialize Socket.IO
    const io = initSocket(server);
    app.locals.io = io;

    // Optional simulation of drivers when SIMULATE_DRIVERS=true
    if (process.env.SIMULATE_DRIVERS === 'true') {
      const simulateDrivers = async () => {
        try {
          const shifts = await prisma.shift.findMany({
            where: { status: 'ACTIVE' },
            include: { site: true }
          });

          for (const shift of shifts) {
            const siteLat = shift.site?.latitude ?? null;
            const siteLng = shift.site?.longitude ?? null;

            let currLat = shift.currentLatitude ?? shift.startLatitude ?? siteLat;
            let currLng = shift.currentLongitude ?? shift.startLongitude ?? siteLng;

            if (siteLat != null && siteLng != null && currLat != null && currLng != null) {
              // move 1% closer to site plus tiny randomness
              currLat = currLat + (siteLat - currLat) * 0.01 + (Math.random() - 0.5) * 0.0001;
              currLng = currLng + (siteLng - currLng) * 0.01 + (Math.random() - 0.5) * 0.0001;
            } else {
              // random walk
              currLat = (currLat ?? 0) + (Math.random() - 0.5) * 0.0005;
              currLng = (currLng ?? 0) + (Math.random() - 0.5) * 0.0005;
            }

            const updated = await prisma.shift.update({
              where: { id: shift.id },
              data: {
                currentLatitude: currLat,
                currentLongitude: currLng,
                lastLocationAt: new Date()
              },
              select: {
                id: true,
                currentLatitude: true,
                currentLongitude: true,
                lastLocationAt: true,
                guard: { select: { id: true, name: true } },
                site: true
              }
            });

            try {
              io.emit('location_update', updated);
            } catch (e) {
              // ignore
            }
          }
        } catch (err) {
          console.error('Simulation error:', err);
        }
      };

      // Start simulation loop
      setInterval(simulateDrivers, parseInt(process.env.SIMULATE_INTERVAL_MS || '5000'));
      console.log('🧪 Driver simulation enabled');
    }

    server.listen(PORT, () => {
      console.log(`🚀 Server is running on port ${PORT}`);
      console.log(`📍 Environment: ${process.env.NODE_ENV}`);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down gracefully...');
  try { await prisma.$disconnect(); } catch(e) {}
  try { const io = require('./socket').getIO(); io.close(); } catch(e) {}
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🛑 Shutting down gracefully...');
  try { await prisma.$disconnect(); } catch(e) {}
  try { const io = require('./socket').getIO(); io.close(); } catch(e) {}
  process.exit(0);
});

startServer();
