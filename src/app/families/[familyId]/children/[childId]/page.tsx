import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { PhotoThumbnail, photoUrl } from "@/components/photo-thumbnail";
import { orNotFound } from "@/server/action-errors";
import { getChildView, type ItemView } from "@/server/items";
import { requireUser } from "@/server/session";
import { CATEGORY_LABELS } from "@/lib/item-categories";
import {
  addItemAction,
  confirmGivenAction,
  deleteItemAction,
  markGivenAction,
  rejectGivenAction,
  removeItemPhotoAction,
  updateItemAction,
} from "./actions";
import { EditableItem, ItemForm } from "./item-form";

export default function ChildPage({ params }: PageProps<"/families/[familyId]/children/[childId]">) {
  return (
    <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
      <Child params={params} />
    </Suspense>
  );
}

async function Child({ params }: { params: Promise<{ familyId: string; childId: string }> }) {
  const { familyId, childId } = await params;
  const user = await requireUser();
  const { child, actor, has, planned } = await orNotFound(() => getChildView(user.id, familyId, childId));
  const isGuardian = actor.role === "GUARDIAN";

  return (
    <>
      <div className="flex flex-col gap-1">
        <Link href={`/families/${familyId}`} className="flex min-h-11 items-center text-amber-800 underline">
          ‹ Back to family
        </Link>
        <h1 className="text-3xl font-bold">{child.name}</h1>
      </div>

      <ItemSection title="Has" empty={`Nothing listed yet for ${child.name}.`}>
        {has.map((item) => (
          <ItemCard key={item.id} item={item} familyId={familyId} childName={child.name} />
        ))}
      </ItemSection>

      <ItemSection title="Planned" empty="No gifts planned yet.">
        {planned.map((item) => (
          <ItemCard key={item.id} item={item} familyId={familyId} childName={child.name} />
        ))}
      </ItemSection>

      <section aria-labelledby="add-heading" className="flex flex-col gap-3 border-t border-amber-200 pt-6">
        <h2 id="add-heading" className="text-xl font-semibold">
          {isGuardian ? "Add something" : `Plan a gift for ${child.name}`}
        </h2>
        <ItemForm
          action={addItemAction.bind(null, familyId, childId)}
          childName={child.name}
          isGuardian={isGuardian}
        />
      </section>
    </>
  );
}

function ItemSection({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  const id = `${title.toLowerCase()}-heading`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-2xl font-bold text-amber-900">
        {title} <span className="text-lg font-normal text-stone-600">({children.length})</span>
      </h2>
      {children.length === 0 ? <p className="text-stone-700">{empty}</p> : <ul className="flex flex-col gap-3">{children}</ul>}
    </section>
  );
}

function ItemCard({ item, familyId, childName }: { item: ItemView; familyId: string; childName: string }) {
  const bound = [familyId, item.childId, item.id] as const;
  const details = (
    <div className="flex items-start gap-3">
      {item.photoId && <PhotoThumbnail src={photoUrl(item.photoId)} alt={item.name} />}
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-semibold">{item.name}</span>
          {item.category && (
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-sm text-stone-700">
              {CATEGORY_LABELS[item.category]}
            </span>
          )}
          {item.status === "GIVEN_PENDING" && (
            <span className="rounded-full bg-amber-200 px-2 py-0.5 text-sm font-medium text-amber-950">
              Awaiting confirmation
            </span>
          )}
        </p>
        {item.fromName && (
          <p className="text-stone-700">
            from {item.fromName}
            {item.fromFormer && " (former member)"}
          </p>
        )}
        {item.note && <p className="whitespace-pre-line break-words">{item.note}</p>}
        {item.url && (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 w-fit items-center text-amber-800 underline"
          >
            View link
          </a>
        )}
      </div>
    </div>
  );

  const actions = (
    <>
      {item.canMarkGiven && (
        <ActionForm action={markGivenAction.bind(null, ...bound)} submitLabel="Mark as given" ariaLabel={`Mark ${item.name} as given`} pendingLabel="Saving…" variant="secondary" className="flex flex-col gap-1" />
      )}
      {item.canConfirm && (
        <>
          <ActionForm action={confirmGivenAction.bind(null, ...bound)} submitLabel="Confirm" ariaLabel={`Confirm ${item.name} was given`} pendingLabel="Confirming…" className="flex flex-col gap-1" />
          <ActionForm action={rejectGivenAction.bind(null, ...bound)} submitLabel="Reject" ariaLabel={`Reject ${item.name} as given`} pendingLabel="Rejecting…" variant="secondary" className="flex flex-col gap-1" />
        </>
      )}
      {item.canEdit && (
        <ActionForm
          action={deleteItemAction.bind(null, ...bound)}
          submitLabel="Delete"
          ariaLabel={`Delete ${item.name}`}
          pendingLabel="Deleting…"
          variant="danger"
          confirmMessage={`Delete “${item.name}”?`}
          className="flex flex-col gap-1"
        />
      )}
    </>
  );

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
      {item.canEdit ? (
        <EditableItem
          item={{ name: item.name, url: item.url, category: item.category, note: item.note, photoId: item.photoId }}
          childName={childName}
          updateAction={updateItemAction.bind(null, ...bound)}
          removePhotoAction={removeItemPhotoAction.bind(null, ...bound)}
          actions={actions}
        >
          {details}
        </EditableItem>
      ) : (
        <>
          {details}
          {(item.canMarkGiven || item.canConfirm) && <div className="flex flex-wrap gap-2">{actions}</div>}
        </>
      )}
    </li>
  );
}
