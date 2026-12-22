// Función de Vitest para escribir la configuración con ayuda de tipos.
import { defineConfig } from 'vitest/config';

// Configuración de las pruebas.
export default defineConfig({
  test: {
    // Qué archivos son pruebas: todo lo que termine en .test.ts dentro de tests/.
    include: ['tests/**/*.test.ts'],
    // Las pruebas corren en Node (no en un navegador simulado).
    environment: 'node',
  },
});
