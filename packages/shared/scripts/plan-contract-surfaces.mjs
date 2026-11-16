function viewId(item) {
  return typeof item?.view === 'string'
    ? item.view
    : typeof item?.viewId === 'string'
      ? item.viewId
      : undefined;
}

function inlineChildren(view) {
  const children = [];
  for (const child of Array.isArray(view?.children) ? view.children : []) {
    if (child?.inline && typeof child.inline === 'object') {
      children.push({ view: child.inline, placement: 'child' });
    }
  }
  for (const tab of Array.isArray(view?.tabs) ? view.tabs : []) {
    if (tab?.inline && typeof tab.inline === 'object') {
      children.push({ view: tab.inline, placement: 'tab' });
    }
  }
  for (const [placement, pane] of [
    ['primary', view?.primary],
    ['secondary', view?.secondary],
  ]) {
    if (pane?.inline && typeof pane.inline === 'object') {
      children.push({ view: pane.inline, placement });
    }
  }
  return children;
}

function referencedViewIds(value) {
  if (Array.isArray(value)) return value.flatMap(referencedViewIds);
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => {
    if (['targetView', 'view', 'viewId'].includes(key) && typeof child === 'string') {
      return [child];
    }
    return referencedViewIds(child);
  });
}

function retainedSurface(view, routeId, parentId, depth, placement) {
  return {
    id: view.id,
    type: view.type,
    routeId,
    parentId,
    depth,
    placement,
    definition: view,
    ...(typeof view.entity === 'string' ? { entity: view.entity } : {}),
  };
}

export function planContractSurfaces(app) {
  const views = Array.isArray(app?.views) ? app.views : [];
  const byId = new Map(
    views
      .filter(view => typeof view?.id === 'string' && typeof view?.type === 'string')
      .map(view => [view.id, view]),
  );
  const navigationIds = (Array.isArray(app?.navigation) ? app.navigation : [])
    .map(viewId)
    .filter(id => typeof id === 'string');
  const rootIds = navigationIds.length > 0 ? navigationIds : [...byId.keys()];
  const routes = rootIds
    .map(id => byId.get(id))
    .filter(Boolean)
    .map(view => ({ id: view.id, type: view.type, definition: view }));

  const surfaces = [];
  const seen = new Set();
  const visit = (view, routeId, parentId = null, depth = 0, placement = 'route') => {
    if (
      !view ||
      typeof view.id !== 'string' ||
      typeof view.type !== 'string' ||
      seen.has(view.id)
    ) {
      return;
    }
    seen.add(view.id);
    surfaces.push(retainedSurface(view, routeId, parentId, depth, placement));
    for (const child of inlineChildren(view)) {
      visit(child.view, routeId, view.id, depth + 1, child.placement);
    }
    for (const linkedId of referencedViewIds(view)) {
      const linkedView = byId.get(linkedId);
      if (linkedView) visit(linkedView, routeId, view.id, depth + 1, 'linked');
    }
    if (view.type === 'CatalogView' && typeof view.entity === 'string') {
      const detailView = views.find(
        candidate => candidate?.type === 'DetailView' && candidate?.entity === view.entity,
      );
      if (detailView) {
        visit(detailView, routeId, view.id, depth + 1, 'selection-detail');
      }
    }
    if (view.type === 'GalleryView' && typeof view.entity === 'string') {
      const detailView = views.find(
        candidate => candidate?.type === 'EntityDetail' && candidate?.entity === view.entity,
      );
      if (detailView) {
        visit(detailView, routeId, view.id, depth + 1, 'selection-detail');
      }
    }
  };
  for (const route of routes) visit(route.definition, route.id);

  const requiredComponents = [];
  const byComponent = new Map();
  for (const surface of surfaces) {
    if (!byComponent.has(surface.type)) {
      requiredComponents.push(surface.type);
      byComponent.set(surface.type, []);
    }
    byComponent.get(surface.type).push(surface.id);
  }

  return {
    routes,
    surfaces,
    requiredComponents,
    byComponent: Object.fromEntries(byComponent),
  };
}
