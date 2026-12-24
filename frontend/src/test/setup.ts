/**
 * Test-only DOM fix. happy-dom's NodeIterator is a plain TreeWalker: once the
 * current node is removed it stops iterating. DOMPurify removes nodes while it
 * iterates, so under happy-dom it would silently skip most of the input (and
 * sanitiser tests would test nothing). Browsers implement the DOM spec's
 * "pre-removing steps"; this iterator approximates them by remembering the
 * node that preceded the current one and resuming from there after a removal.
 */
class RemovalSafeNodeIterator {
  readonly root: Node;
  readonly whatToShow: number;
  readonly filter: NodeFilter | null;
  private reference: Node | null = null;
  private preceding: Node | null = null;

  constructor(root: Node, whatToShow = 0xffffffff, filter: NodeFilter | null = null) {
    this.root = root;
    this.whatToShow = whatToShow;
    this.filter = filter;
  }

  private following(node: Node): Node | null {
    if (node.firstChild) return node.firstChild;
    for (let n: Node | null = node; n && n !== this.root; n = n.parentNode) {
      if (n.nextSibling) return n.nextSibling;
    }
    return null;
  }

  private precedingOf(node: Node): Node | null {
    if (node === this.root) return null;
    let prev = node.previousSibling;
    if (!prev) return node.parentNode;
    while (prev.lastChild) prev = prev.lastChild;
    return prev;
  }

  private accepts(node: Node): boolean {
    if (!(this.whatToShow & (1 << (node.nodeType - 1)))) return false;
    if (!this.filter) return true;
    const fn = typeof this.filter === 'function' ? this.filter : this.filter.acceptNode.bind(this.filter);
    return fn(node) === 1; // NodeFilter.FILTER_ACCEPT
  }

  nextNode(): Node | null {
    let node: Node | null;
    if (this.reference === null) {
      node = this.root;
    } else {
      // The current node was removed: continue from whatever preceded it.
      const removed = this.reference !== this.root && !this.root.contains(this.reference);
      node = this.following(removed ? (this.preceding ?? this.root) : this.reference);
    }
    while (node && !this.accepts(node)) node = this.following(node);
    if (node) {
      this.reference = node;
      this.preceding = this.precedingOf(node);
    }
    return node;
  }

  previousNode(): Node | null {
    throw new Error('previousNode is not implemented in the test NodeIterator');
  }

  detach() {}
}

// happy-dom's global `Document` is not the class `document` is built from, so
// patch whichever prototype in the document's chain owns the method.
let owner: object | null = document;
while (owner && !Object.prototype.hasOwnProperty.call(owner, 'createNodeIterator')) {
  owner = Object.getPrototypeOf(owner) as object | null;
}

Object.defineProperty(owner ?? Document.prototype, 'createNodeIterator', {
  configurable: true,
  value(root: Node, whatToShow?: number, filter?: NodeFilter | null) {
    return new RemovalSafeNodeIterator(root, whatToShow, filter ?? null);
  },
});

/**
 * Second happy-dom gap: its base `Node.prototype.nodeName` getter returns ''
 * and only subclasses override it. DOMPurify reads nodeName through the
 * Node.prototype getter (so a clobbered element can't lie about its name),
 * which under happy-dom makes every node look unnamed and get removed. In
 * browsers that getter is polymorphic, so make it dispatch the same way.
 */
let nodeProto: object | null = Node.prototype;
while (nodeProto && !Object.prototype.hasOwnProperty.call(nodeProto, 'nodeName')) {
  nodeProto = Object.getPrototypeOf(nodeProto) as object | null;
}
if (nodeProto) {
  const base = nodeProto;
  Object.defineProperty(base, 'nodeName', {
    configurable: true,
    get(this: Node) {
      for (
        let p = Object.getPrototypeOf(this) as object | null;
        p && p !== base;
        p = Object.getPrototypeOf(p) as object | null
      ) {
        const getter = Object.getOwnPropertyDescriptor(p, 'nodeName')?.get;
        if (getter) return getter.call(this) as string;
      }
      return '';
    },
  });
}
