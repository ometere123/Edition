import {defineConfig} from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",
  use:{
    baseURL:"http://localhost:3000",browserName:"chromium",
    launchOptions:process.env.EDITION_CHROMIUM?{executablePath:process.env.EDITION_CHROMIUM}:undefined,
    trace:"retain-on-failure",screenshot:"only-on-failure"
  },
  webServer:[
    {command:"node tests/support/serve.mjs",url:"http://127.0.0.1:3002/v1/health",timeout:15000},
    {command:"npm run start",url:"http://localhost:3000",env:{EDITION_SERVER_API:"http://127.0.0.1:3002"},timeout:60000}
  ],
  reporter:"list"
});
