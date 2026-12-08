import {defineConfig} from "@playwright/test";
export default defineConfig({testDir:"./e2e",use:{baseURL:"http://localhost:3000",browserName:"chromium",trace:"retain-on-failure",screenshot:"only-on-failure"},webServer:{command:"npm run start",url:"http://localhost:3000",reuseExistingServer:!process.env.CI,timeout:60000},reporter:"list"});
