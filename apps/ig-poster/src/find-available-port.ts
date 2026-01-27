import net from 'net';

/**
 * Find an available port starting from the preferred port.
 * Tries the preferred port first, then increments until an available port is found.
 * 
 * @param preferredPort - The port to try first (default: 4011)
 * @param maxAttempts - Maximum number of ports to try (default: 20)
 * @returns Promise<number> - The available port number
 * @throws Error if no available port is found within maxAttempts
 */
export async function findAvailablePort(preferredPort = 4011, maxAttempts = 20): Promise<number> {
  for (let offset = 0; offset < maxAttempts; offset++) {
    const port = preferredPort + offset;
    
    try {
      const isAvailable = await checkPortAvailable(port);
      if (isAvailable) {
        if (offset > 0) {
          console.log(`[PORT] Preferred port ${preferredPort} unavailable, using fallback port ${port}`);
        }
        return port;
      }
    } catch (err) {
      // If check fails, consider port unavailable and try next
      continue;
    }
  }
  
  throw new Error(`No available port found in range ${preferredPort}-${preferredPort + maxAttempts - 1}`);
}

/**
 * Check if a port is available by attempting to listen on it.
 * 
 * @param port - Port number to check
 * @returns Promise<boolean> - true if port is available, false otherwise
 */
function checkPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        resolve(false);
      } else {
        resolve(false); // Consider any error as unavailable
      }
    });
    
    server.once('listening', () => {
      server.close(() => {
        resolve(true);
      });
    });
    
    server.listen(port, '127.0.0.1');
  });
}
