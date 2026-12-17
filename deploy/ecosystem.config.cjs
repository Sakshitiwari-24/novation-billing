module.exports = {
  apps: [
    {
      name: "novation-billing-api",
      script: "./server/dist/index.js",
      instances: "max",
      exec_mode: "cluster",
      env_production: {
        NODE_ENV: "production",
        PORT: 4000,
      },
      max_memory_restart: "512M",
      error_file: "/var/log/novation-billing/error.log",
      out_file: "/var/log/novation-billing/out.log",
      merge_logs: true,
    },
  ],
};
