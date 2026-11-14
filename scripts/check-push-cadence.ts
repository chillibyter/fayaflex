import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "../server/db";
import { reserveEngagement } from "../server/pushCadence";
const rollback = new Error("ROLLBACK_TEST");
try {
  await db.transaction(async tx => {
    const id=randomUUID();
    await tx.execute(sql`INSERT INTO users(id,username,email) VALUES (${id},${`test-${id}`},${`${id}@example.invalid`})`);
    // Claims stay within this enclosing rollback transaction. No provider calls.
    const database = tx as unknown as Pick<typeof db,"transaction">;
    const at=new Date(); at.setUTCHours(8,0,0,0);
    const payload={type:"teammateActivity",title:"Test",body:"Test",url:"/teams/test",data:{engagementKey:"test-one"}};
    assert.equal(await reserveEngagement(id,payload,at,database),true);
    assert.equal(await reserveEngagement(id,payload,at,database),false);
    assert.equal(await reserveEngagement(id,{...payload,data:{engagementKey:"test-two"}},at,database),false);
    throw rollback;
  });
} catch(error) {
  if(error!==rollback) throw error;
  console.log("PASS: real SQL claim, duplicate and cooldown suppression; all test writes rolled back; no sends");
} finally { await pool.end(); }
