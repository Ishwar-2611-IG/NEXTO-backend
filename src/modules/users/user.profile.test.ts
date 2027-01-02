import assert from "node:assert/strict";
import test from "node:test";
import { User } from "./user.model.js";
import { updateProfileSchema } from "./user.validation.js";
import { updateCurrentProfile } from "./user.service.js";

test("profile name update rejects email, role, password and operator injection", () => {
  assert.deepEqual(updateProfileSchema.parse({ name: " Alice Test " }), { name: "Alice Test" });
  for (const input of [{ name:"Al", role:"admin" }, { name:"Al", email:"victim@example.invalid" }, { name:"Al", passwordHash:"secret" }, { name:{$ne:""} }, {name:" "}, {name:"a".repeat(81)}]) assert.equal(updateProfileSchema.safeParse(input).success,false);
});

test("profile update can only mutate the authenticated user's name and returns safe data", async () => {
  const original = User.findOneAndUpdate;
  const id = "507f1f77bcf86cd799439011";
  let found = true; let updates = 0;
  User.findOneAndUpdate = ((filter: unknown, write: unknown, options: unknown) => {
    updates++;
    assert.deepEqual(filter, {_id:id,isActive:true,mustChangePassword:{$ne:true}});
    assert.deepEqual(write, {$set:{name:"Updated Name"}});
    assert.deepEqual(options, {new:true,runValidators:true});
    return {exec:async()=>found ? User.hydrate({_id:id,name:"Updated Name",email:"member@example.invalid",passwordHash:"never-public",role:"customer",isActive:true}) : null};
  }) as unknown as typeof User.findOneAndUpdate;
  try {
    const user = await updateCurrentProfile(id,{name:" Updated Name "});
    assert.equal(user.name,"Updated Name"); assert.equal(user.id,id); assert.equal(user.role,"customer");
    assert.equal("passwordHash" in user,false);
    await assert.rejects(updateCurrentProfile(id,{name:"Updated Name",role:"admin"} as never), {code:"VALIDATION_ERROR"});
    assert.equal(updates,1);
    found=false;
    await assert.rejects(updateCurrentProfile(id,{name:"Updated Name"}), {code:"ACCOUNT_UNAVAILABLE"});
  } finally { User.findOneAndUpdate=original; }
});
