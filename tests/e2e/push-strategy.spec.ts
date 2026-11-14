import { test, expect } from "playwright/test";
test("notification strategy opt-outs and specific push landing", async ({page}) => {
  const patches:any[]=[];
  await page.addInitScript(()=>localStorage.setItem("fayaflex_onboarding_seen_push-test","true"));
  await page.route("**/api/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    let body:any=[];
    if(path==="/api/auth/user") body={id:"push-test",username:"tester",firstName:"Test",townId:"town"};
    if(path==="/api/activation/progress") body={hasMeaningfulActivity:true,healthConnected:true,teamJoined:true,activeTeammates:2};
    if(path==="/api/notifications/preferences"){
      body={teammateActivity:true,closeRank:true,challengeDeadline:true};
      if(route.request().method()==="PATCH") {patches.push(route.request().postDataJSON());body={...body,...patches.at(-1)};}
    }
    await route.fulfill({json:body});
  });
  await page.goto("/notifications/settings?fromPush=1");
  await expect(page).toHaveURL(/\/notifications\/settings$/);
  await expect(page.getByTestId("notification-cadence")).toContainText("four hours");
  await page.getByTestId("switch-teammateActivity").click();
  await expect.poll(()=>patches.length).toBe(1);
  expect(patches[0].teammateActivity).toBe(false);
});
