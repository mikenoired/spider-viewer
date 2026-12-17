import { sql } from "drizzle-orm";

import type { getDb } from "@/lib/db";

import type { InstallationStatus } from "./shared";

type Reader = Pick<ReturnType<typeof getDb>, "execute">;
type AcceptedItem = { cableId: string; approvalId: string; commissioned: boolean };

// Only a live approval establishes membership. A percentage, a manual board move
// or a scan attached later must never be treated as an acceptance.
export async function acceptedItems(db: Reader, listId?: string) {
	return db.execute<AcceptedItem>(sql`
 with decisions as (
 select distinct on (e.list_id) e.id, e.list_id, e.created_at, e.event_type, e.payload->'mountedCableIds' as mounted
 from task_events e join priority_room_lists l on l.id=e.list_id
 where l.status in ('adjustment','done') and e.reverted_at is null
 -- A return or a new handoff supersedes the earlier acceptance even after a manual move.
 and (e.event_type in ('return', 'split', 'complete', 'accept', 'split_created')
      or (e.event_type='historical_commissioning' and l.status='done' and e.payload ? 'sourceUploadId' and jsonb_typeof(e.payload->'mountedCableIds')='array')
      or (e.event_type='confirm' and e.payload->>'fromStatus'='curator_review')
      or (e.event_type='move' and e.payload->>'toStatus' in ('formed','in_progress','curator_review')))
 ${listId ? sql`and e.list_id=${listId}` : sql``}
 order by e.list_id,e.created_at desc,e.id desc
 ), approvals as (
 select * from decisions where event_type in ('confirm', 'split_created', 'historical_commissioning')
 ), accepted as (
 select a.id,a.list_id,a.event_type,jsonb_array_elements_text(a.mounted) as cable_id
 from approvals a where a.mounted is not null
 union all
 -- Older approvals did not freeze the accepted ids. Exclude later additions.
 select a.id,a.list_id,a.event_type,i.cable_id::text
 from approvals a join cable_list_items i on i.list_id=a.list_id
 where a.mounted is null and i.is_completed and i.completed_at <= a.created_at
 ), marks as (
 select distinct on (list_id,payload->>'approvalId',payload->>'cableId')
 list_id,payload->>'approvalId' as approval_id,payload->>'cableId' as cable_id,
 payload->>'ready'='true' as ready
 from task_events
 where event_type='item_commissioning' and reverted_at is null
 ${listId ? sql`and list_id=${listId}` : sql``}
 order by list_id,payload->>'approvalId',payload->>'cableId',created_at desc,id desc
 )
 select i.cable_id as "cableId", a.id as "approvalId", coalesce(m.ready,a.event_type='historical_commissioning') as commissioned
 from accepted a join cable_list_items i on i.list_id=a.list_id and i.cable_id::text=a.cable_id
 left join marks m on m.list_id=a.list_id and m.approval_id=a.id::text and m.cable_id=a.cable_id
 `);
}

export async function installationStates(db: Reader) {
	const states = new Map<string, InstallationStatus>();
	for (const { cableId, commissioned } of await acceptedItems(db)) {
		if (commissioned || !states.has(cableId)) states.set(cableId, commissioned ? "commissioned" : "mounted");
	}
	return states;
}
