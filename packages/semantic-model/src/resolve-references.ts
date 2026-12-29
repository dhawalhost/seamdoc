/**
 * Resolves Markdown reference-style links and images (`[text][id]`,
 * `![alt][id]`) into their inline equivalents. References are a Markdown
 * notation detail, so they are removed before the SDM is built.
 */

import type { Definition, ImageReference, LinkReference, Nodes, Root } from '@seamdoc/ast';

type Definitions = ReadonlyMap<string, Definition>;

export function resolveReferences(root: Root): Root {
  const definitions = new Map<string, Definition>();
  collectDefinitions(root, definitions);
  // References only parse when a definition exists, so nothing to resolve.
  return definitions.size === 0 ? root : (resolveNode(root, definitions) as Root);
}

function collectDefinitions(node: Nodes, definitions: Map<string, Definition>): void {
  // CommonMark: when identifiers collide, the first definition wins.
  if (node.type === 'definition' && !definitions.has(node.identifier)) {
    definitions.set(node.identifier, node);
  }
  if ('children' in node) {
    node.children.forEach((child) => collectDefinitions(child, definitions));
  }
}

function resolveNode(node: Nodes, definitions: Definitions): Nodes {
  if (node.type === 'imageReference') {
    return resolveImage(node, definitions);
  }
  if (!('children' in node)) {
    return node;
  }
  const children = node.children.map((child) => resolveNode(child, definitions));
  if (node.type === 'linkReference') {
    return resolveLink(node, children as LinkReference['children'], definitions);
  }
  return { ...node, children } as Nodes;
}

function resolveLink(
  node: LinkReference,
  children: LinkReference['children'],
  definitions: Definitions,
): Nodes {
  const definition = definitions.get(node.identifier);
  return {
    type: 'link',
    url: definition?.url ?? '',
    title: definition?.title ?? null,
    children,
  };
}

function resolveImage(node: ImageReference, definitions: Definitions): Nodes {
  const definition = definitions.get(node.identifier);
  return {
    type: 'image',
    url: definition?.url ?? '',
    title: definition?.title ?? null,
    alt: node.alt ?? '',
  };
}
