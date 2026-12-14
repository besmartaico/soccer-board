"use client";
import React, { useEffect, useRef, useState } from "react";

export type PlayerPayload = {
  id: string; name: string; grade?: string; returning?: string;
  primary?: string; likelihood?: string; pos1?: string; pos2?: string;
  notes?: string; pictureUrl?: string;
};
export type PlacedPlayer = { id: string; x: number; y: number; w?: number; h?: number; player: PlayerPayload; };
export type BoardTool = "pointer" | "select" | "lane" | "text" | "note" | "token" | "ball" | "snip";
type Rect = { x: number; y: number; w: number; h: number };
function rectFrom(a: {x:number;y:number}, b: {x:number;y:number}): Rect {
  return { x: Math.min(a.x,b.x), y: Math.min(a.y,b.y), w: Math.abs(a.x-b.x), h: Math.abs(a.y-b.y) };
}
function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
export type BoardObject = {
  id: string;
  kind: "lane" | "text" | "note" | "token" | "ball";
  x: number; y: number; w: number; h: number;
  title?: string; text?: string; color?: string;
  tokenLabel?: string; tokenColor?: string;
};

function gradeColor(grade?: string): string {
  const g = parseInt((grade ?? "").replace(/[^0-9]/g,""), 10);
  if (g===12) return "#7f1630";
  if (g===11) return "#1a1a1a";
  if (g===10) return "#6b7280";
  if (g===9)  return "#e5e7eb";
  return "#2d3748";
}
function gradeTextColor(grade?: string): string {
  const g = parseInt((grade ?? "").replace(/[^0-9]/g,""), 10);
  return g===9 ? "#111827" : "#ffffff";
}
function uid() { return Math.random().toString(36).slice(2,10); }

type Props = {
  editMode: boolean; objectsLocked?: boolean;
  placed: PlacedPlayer[]; onPlacedChange: (next: PlacedPlayer[]) => void;
  playerDragMime: string; objectDragMime: string;
  backgroundUrl?: string | null;
  onOpenPlayer?: (id: string) => void;
  canvasWidth?: number; canvasHeight?: number;
  objects: BoardObject[]; onObjectsChange: (next: BoardObject[]) => void;
  tool: BoardTool; onToolChange: (t: BoardTool) => void;
  cardSizeMode?: "large" | "medium" | "small" | "x-small";
  onAddPlayerToBoard?: (player: PlayerPayload) => void;
  bgSize?: { w: number; h: number };
  onBgSizeChange?: (s: { w: number; h: number }) => void;
  bgLocked?: boolean;
  onBgLockedChange?: (locked: boolean) => void;
};

const CARD = { large:{w:180,h:200}, medium:{w:140,h:140}, small:{w:110,h:110}, "x-small":{w:140,h:44} };
const MAROON = "#7f1630";
const DARK   = "#0d1117";
const MID    = "#161b27";

export default function HtmlBoard({
  editMode, objectsLocked=false, placed, onPlacedChange,
  playerDragMime, objectDragMime, backgroundUrl,
  onOpenPlayer, canvasWidth=3000, canvasHeight=2000,
  objects, onObjectsChange, tool, onToolChange,
  cardSizeMode="medium", onAddPlayerToBoard,
  bgSize: bgSizeProp,
  onBgSizeChange,
  bgLocked: bgLockedProp,
  onBgLockedChange,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef    = useRef<HTMLDivElement>(null);
  const [pan,  setPan]  = useState({x:60,y:60});
  const [zoom, setZoom] = useState(0.7);
  const panRef  = useRef(pan);  panRef.current  = pan;
  const zoomRef = useRef(zoom); zoomRef.current = zoom;

  const isPanning    = useRef(false);
  const panStart     = useRef({x:0,y:0,px:0,py:0});
  const movingPlayer = useRef<{id:string;ox:number;oy:number}|null>(null);
  const movingObj    = useRef<{id:string;ox:number;oy:number}|null>(null);
  const resizingObj  = useRef<{id:string;startX:number;startY:number;ow:number;oh:number}|null>(null);
  const resizingBg      = useRef<{startX:number;startY:number;ow:number;oh:number}|null>(null);
  const resizingPlayer  = useRef<{id:string;startX:number;startY:number;ow:number;oh:number}|null>(null);

  const [editingObjId, setEditingObjId] = useState<string|null>(null);
  const [selectedIds, setSelectedIds]   = useState<Set<string>>(new Set());
  // Drag-to-select box (Sel tool) and the "print area" box (Snip tool), in board coords.
  const [marquee, setMarquee] = useState<Rect|null>(null);
  const marqueeRef = useRef(marquee); marqueeRef.current = marquee;
  const marqueeStart = useRef<{x:number;y:number}|null>(null);
  const [snip, setSnip] = useState<Rect|null>(null);
  const snipRef = useRef(snip); snipRef.current = snip;
  const snipStart = useRef<{x:number;y:number}|null>(null);
  const [stackGap, setStackGap] = useState(12);
  const [bgSizeLocal, setBgSizeLocal] = useState({w:1400,h:900});
  const [bgLockedLocal, setBgLockedLocal] = useState(false);
  const bgSize   = bgSizeProp   ?? bgSizeLocal;
  const bgLocked = bgLockedProp ?? bgLockedLocal;
  function setBgSize(s:{w:number,h:number}) { setBgSizeLocal(s); onBgSizeChange?.(s); }
  function setBgLocked(v:boolean) { setBgLockedLocal(v); onBgLockedChange?.(v); }
  const cardSize = CARD[cardSizeMode];

  function clientToCanvas(cx:number,cy:number){
    const r=containerRef.current!.getBoundingClientRect();
    return {x:(cx-r.left-panRef.current.x)/zoomRef.current, y:(cy-r.top-panRef.current.y)/zoomRef.current};
  }

  // ── Scroll to pan, Ctrl+scroll to zoom, BLOCK pinch ─────────────────────
  useEffect(()=>{
    const el=containerRef.current; if(!el) return;
    const onWheel=(e:WheelEvent)=>{
      e.preventDefault();
      if(e.ctrlKey||e.metaKey){
        const f=e.deltaY>0?0.92:1.08;
        setZoom(z=>Math.min(3,Math.max(0.15,z*f)));
      } else {
        setPan(p=>({x:p.x-e.deltaX, y:p.y-e.deltaY}));
      }
    };
    // Two-finger pan to scroll canvas; block pinch-zoom (browser default)
  let lastMid = { x: 0, y: 0 };
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      lastMid = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
    }
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      const mid = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
      const dx = mid.x - lastMid.x;
      const dy = mid.y - lastMid.y;
      setPan(p => ({ x: p.x + dx, y: p.y + dy }));
      lastMid = mid;
    }
  };
  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("touchstart", onTouchStart, { passive: false });
  el.addEventListener("touchmove", onTouchMove, { passive: false });
  return () => {
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("touchstart", onTouchStart);
    el.removeEventListener("touchmove", onTouchMove);
  };
},[]);

  // ── Keyboard delete ───────────────────────────────────────────────────────
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if(!editMode||objectsLocked) return;
      if((e.key==="Delete"||e.key==="Backspace")&&selectedIds.size>0){
        if((e.target as HTMLElement).tagName==="INPUT"||(e.target as HTMLElement).tagName==="TEXTAREA") return;
        onPlacedChange(placed.filter(p=>!selectedIds.has(p.id)));
        onObjectsChange(objects.filter(o=>!selectedIds.has(o.id)));
        setSelectedIds(new Set());
      }
    };
    window.addEventListener("keydown",onKey);
    return()=>window.removeEventListener("keydown",onKey);
  },[editMode,objectsLocked,selectedIds,placed,objects]);

  // ── Align / distribute the selection ──────────────────────────────────────
  // Every selected card and object as a rect (players fall back to the
  // card-size defaults when they have no size of their own).
  function itemRects(){
    const r: {id:string; x:number; y:number; w:number; h:number}[] = [];
    for(const pp of placed) r.push({id:pp.id, x:pp.x, y:pp.y, w:pp.w??cardSize.w, h:pp.h??cardSize.h});
    for(const o of objects) r.push({id:o.id, x:o.x, y:o.y, w:o.w, h:o.h});
    return r;
  }
  function applyPositions(pos: Record<string,{x:number;y:number}>){
    if(placed.some(p=>pos[p.id]))  onPlacedChange(placed.map(p=>pos[p.id]?{...p,...pos[p.id]}:p));
    if(objects.some(o=>pos[o.id])) onObjectsChange(objects.map(o=>pos[o.id]?{...o,...pos[o.id]}:o));
  }
  type ArrangeOp = "left"|"hcenter"|"right"|"top"|"vcenter"|"bottom"|"hspace"|"vspace"|"row"|"column";
  function arrange(op: ArrangeOp){
    const sel=itemRects().filter(r=>selectedIds.has(r.id));
    if(sel.length<2) return;
    const minX=Math.min(...sel.map(r=>r.x)), maxR=Math.max(...sel.map(r=>r.x+r.w));
    const minY=Math.min(...sel.map(r=>r.y)), maxB=Math.max(...sel.map(r=>r.y+r.h));
    const pos: Record<string,{x:number;y:number}>={};
    const set=(r:{id:string}, x:number, y:number)=>{ pos[r.id]={x:Math.round(x), y:Math.round(y)}; };
    switch(op){
      case "left":    sel.forEach(r=>set(r,minX,r.y)); break;
      case "hcenter": { const c=(minX+maxR)/2; sel.forEach(r=>set(r,c-r.w/2,r.y)); break; }
      case "right":   sel.forEach(r=>set(r,maxR-r.w,r.y)); break;
      case "top":     sel.forEach(r=>set(r,r.x,minY)); break;
      case "vcenter": { const c=(minY+maxB)/2; sel.forEach(r=>set(r,r.x,c-r.h/2)); break; }
      case "bottom":  sel.forEach(r=>set(r,r.x,maxB-r.h)); break;
      // Even spacing: the outermost two stay put, the rest spread between them.
      case "hspace": { const s=[...sel].sort((a,b)=>a.x-b.x); const g=(maxR-minX-s.reduce((n,r)=>n+r.w,0))/(s.length-1); let x=minX; s.forEach(r=>{set(r,x,r.y); x+=r.w+g;}); break; }
      case "vspace": { const s=[...sel].sort((a,b)=>a.y-b.y); const g=(maxB-minY-s.reduce((n,r)=>n+r.h,0))/(s.length-1); let y=minY; s.forEach(r=>{set(r,r.x,y); y+=r.h+g;}); break; }
      // Row / column: tidy into one line with a fixed gap, keeping the current order.
      case "row":    { const s=[...sel].sort((a,b)=>a.x-b.x||a.y-b.y); let x=minX; s.forEach(r=>{set(r,x,minY); x+=r.w+stackGap;}); break; }
      case "column": { const s=[...sel].sort((a,b)=>a.y-b.y||a.x-b.x); let y=minY; s.forEach(r=>{set(r,minX,y); y+=r.h+stackGap;}); break; }
    }
    applyPositions(pos);
  }

  // ── Print a region without the background ─────────────────────────────────
  // Clones the board DOM, drops the background image / grid dots and the
  // editing chrome, crops to the box the user dragged, and opens it in a
  // new tab on white that fits one Letter page, then prints. Player
  // photos and card colours stay; only the board background goes.
  function openSnipPrint(rect: Rect){
    const src=canvasRef.current; if(!src) return;
    const clone=src.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('[data-print="skip"]').forEach(n=>n.remove());
    clone.querySelectorAll<HTMLElement>('[data-kind="text"]').forEach(n=>{ n.style.color="#111827"; n.style.textShadow="none"; });
    clone.querySelectorAll<HTMLElement>('*').forEach(el=>{ if(el.style.outline) el.style.outline="none"; });
    // A field being edited prints as its text.
    clone.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea').forEach(el=>{
      const span=document.createElement('span'); span.textContent=el.value; span.setAttribute('style', el.getAttribute('style')||''); el.replaceWith(span);
    });
    clone.style.left=`${-rect.x}px`; clone.style.top=`${-rect.y}px`; clone.style.transform="none";
    const wrap=document.createElement('div');
    wrap.id='snip';
    wrap.style.cssText=`position:relative;width:${Math.round(rect.w)}px;height:${Math.round(rect.h)}px;overflow:hidden;background:#fff;`;
    wrap.appendChild(clone);

    const landscape=rect.w>rect.h;
    const margin=0.4*96;                                  // 0.4in each side
    const pw=(landscape?11:8.5)*96-2*margin, ph=(landscape?8.5:11)*96-2*margin;   // Letter
    const s=Math.min(1, pw/rect.w, ph/rect.h);
    const win=window.open('', '_blank');
    if(!win){ alert('The browser blocked the print tab. Allow pop-ups for this site and try again.'); return; }
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Board print</title><base href="${location.origin}/">
<style>
  @page{size:${landscape?'landscape':'portrait'};margin:0.4in}
  html,body{margin:0;background:#fff;color:#111;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  *{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
  .bar{display:flex;gap:10px;align-items:center;padding:10px 14px;background:#161b27;color:#94a3b8;font-size:13px}
  .bar button{padding:6px 14px;border-radius:6px;border:1px solid #2a3040;background:#7f1630;color:#fff;cursor:pointer;font-weight:600;font-size:13px}
  .bar button.ghost{background:transparent;color:#94a3b8}
  #stage{padding:16px}
  #snip{zoom:${s}}
  @media print{.no-print{display:none!important}#stage{padding:0}}
</style></head><body>
<div class="bar no-print"><button onclick="window.print()">🖨 Print</button><button class="ghost" onclick="window.close()">Close</button><span>Background removed · fits one ${landscape?'landscape':'portrait'} Letter page at ${Math.round(s*100)}%</span></div>
<div id="stage"></div>
</body></html>`);
    win.document.close();
    const stage=win.document.getElementById('stage'); if(!stage) return;
    stage.appendChild(win.document.importNode(wrap, true));
    const imgs=Array.from(stage.querySelectorAll('img'));
    Promise.all(imgs.map(i=>i.complete?Promise.resolve():new Promise<void>(res=>{ i.onload=()=>res(); i.onerror=()=>res(); })))
      .then(()=>setTimeout(()=>{ try{ win.focus(); win.print(); }catch{} }, 300));
  }

  // ── Canvas pointer events ─────────────────────────────────────────────────
  function onCanvasPointerDown(e:React.PointerEvent){
    if(e.button===2) return;
    // Snip tool (any mode): drag a box to print.
    if(tool==="snip"){
      const pos=clientToCanvas(e.clientX,e.clientY);
      snipStart.current=pos; setSnip({x:pos.x,y:pos.y,w:0,h:0});
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
    // Sel tool: drag a box to select everything inside it.
    if(editMode&&!objectsLocked&&tool==="select"){
      const pos=clientToCanvas(e.clientX,e.clientY);
      marqueeStart.current=pos; setMarquee({x:pos.x,y:pos.y,w:0,h:0});
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
    if(true){ /* always pan when canvas pointerdown reaches here; descendants stopPropagation if they handle it */
      if(editMode&&!objectsLocked&&tool!=="pointer"&&tool!=="select"){
        const pos=clientToCanvas(e.clientX,e.clientY);
        if(tool==="lane")       onObjectsChange([...objects,{id:uid(),kind:"lane",x:pos.x-100,y:pos.y-30,w:200,h:60,title:"Lane"}]);
        else if(tool==="text")  onObjectsChange([...objects,{id:uid(),kind:"text",x:pos.x-50,y:pos.y-12,w:100,h:24,text:"Label"}]);
        else if(tool==="note")  onObjectsChange([...objects,{id:uid(),kind:"note",x:pos.x-60,y:pos.y-40,w:120,h:80,text:"Note",color:"#fef08a"}]);
        else if(tool==="token") onObjectsChange([...objects,{id:uid(),kind:"token",x:pos.x-20,y:pos.y-20,w:40,h:40,tokenLabel:"1",tokenColor:MAROON}]);
        else if(tool==="ball")  onObjectsChange([...objects,{id:uid(),kind:"ball",x:pos.x-22,y:pos.y-22,w:44,h:44}]);
        onToolChange("pointer");
        return;
      }
      isPanning.current=true;
      panStart.current={x:e.clientX,y:e.clientY,px:panRef.current.x,py:panRef.current.y};
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setSelectedIds(new Set());
      return;
    }
  }
  function onCanvasPointerMove(e:React.PointerEvent){
    if(snipStart.current){ setSnip(rectFrom(snipStart.current, clientToCanvas(e.clientX,e.clientY))); return; }
    if(marqueeStart.current){ setMarquee(rectFrom(marqueeStart.current, clientToCanvas(e.clientX,e.clientY))); return; }
    if(isPanning.current){
      setPan({x:panStart.current.px+(e.clientX-panStart.current.x),y:panStart.current.py+(e.clientY-panStart.current.y)});
      return;
    }
    if(movingPlayer.current&&editMode&&!objectsLocked){
      const pos=clientToCanvas(e.clientX,e.clientY);
      const{id,ox,oy}=movingPlayer.current;
      onPlacedChange(placed.map(p=>p.id===id?{...p,x:pos.x-ox,y:pos.y-oy}:p));
      return;
    }
    if(movingObj.current&&editMode&&!objectsLocked){
      const pos=clientToCanvas(e.clientX,e.clientY);
      const{id,ox,oy}=movingObj.current;
      onObjectsChange(objects.map(o=>o.id===id?{...o,x:pos.x-ox,y:pos.y-oy}:o));
      return;
    }
    if(resizingObj.current&&editMode&&!objectsLocked){
      const pos=clientToCanvas(e.clientX,e.clientY);
      const{id,startX,startY,ow,oh}=resizingObj.current;
      onObjectsChange(objects.map(o=>o.id===id?{...o,w:Math.max(20,ow+(pos.x-startX)),h:Math.max(20,oh+(pos.y-startY))}:o));
      return;
    }
    if(resizingPlayer.current&&editMode&&!objectsLocked){
      const pos=clientToCanvas(e.clientX,e.clientY);
      const{id,startX,startY,ow,oh}=resizingPlayer.current;
      const nw=Math.max(60,ow+(pos.x-startX));
      const nh=Math.max(50,oh+(pos.y-startY));
      onPlacedChange(placed.map(p=>p.id===id?{...p,w:nw,h:nh}:p));
      return;
    }
    if(resizingBg.current&&!bgLocked){
      const pos=clientToCanvas(e.clientX,e.clientY);
      const{startX,startY,ow,oh}=resizingBg.current;
      setBgSize({w:Math.max(200,ow+(pos.x-startX)),h:Math.max(150,oh+(pos.y-startY))});
      return;
    }
  }
  function onCanvasPointerUp(e?:React.PointerEvent){
    if(snipStart.current){
      const r=snipRef.current; snipStart.current=null; setSnip(null);
      onToolChange("pointer");
      if(r&&r.w>20&&r.h>20) openSnipPrint(r);
      return;
    }
    if(marqueeStart.current){
      const r=marqueeRef.current; marqueeStart.current=null; setMarquee(null);
      if(r&&(r.w>4||r.h>4)){
        const ids=itemRects().filter(it=>intersects(it,r)).map(it=>it.id);
        setSelectedIds(prev=>e?.shiftKey?new Set([...prev,...ids]):new Set(ids));
      } else setSelectedIds(new Set());   // a plain click on empty board clears
      return;
    }
    isPanning.current=false;
    movingPlayer.current=null;
    movingObj.current=null;
    resizingObj.current=null;
    resizingBg.current=null;
    resizingPlayer.current=null;
  }

  // ── Drop from roster ──────────────────────────────────────────────────────
  function onCanvasDragOver(e:React.DragEvent){if(!editMode||objectsLocked)return;e.preventDefault();e.dataTransfer.dropEffect="copy";}
  function onCanvasDrop(e:React.DragEvent){
    if(!editMode||objectsLocked)return;e.preventDefault();
    const raw=e.dataTransfer.getData(playerDragMime);if(!raw)return;
    const player:PlayerPayload=JSON.parse(raw);
    const pos=clientToCanvas(e.clientX,e.clientY);
    const existing=placed.find(p=>p.player.id===player.id);
    if(existing) onPlacedChange(placed.map(p=>p.player.id===player.id?{...p,x:pos.x-cardSize.w/2,y:pos.y-cardSize.h/2}:p));
    else onPlacedChange([...placed,{id:uid(),player,x:pos.x-cardSize.w/2,y:pos.y-cardSize.h/2,w:cardSize.w,h:cardSize.h}]);
  }

  // ── Player card pointer ───────────────────────────────────────────────────
  function onPlayerPointerDown(e:React.PointerEvent,pp:PlacedPlayer){
    if(!editMode||objectsLocked)return;e.stopPropagation();
    const pos=clientToCanvas(e.clientX,e.clientY);
    movingPlayer.current={id:pp.id,ox:pos.x-pp.x,oy:pos.y-pp.y};
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if(tool==="select") setSelectedIds(prev=>{const n=new Set(prev);n.has(pp.id)?n.delete(pp.id):n.add(pp.id);return n;});
  }

  // ── Object pointer ────────────────────────────────────────────────────────
  function onObjPointerDown(e:React.PointerEvent,obj:BoardObject){
    if(!editMode||objectsLocked)return;e.stopPropagation();
    const pos=clientToCanvas(e.clientX,e.clientY);
    movingObj.current={id:obj.id,ox:pos.x-obj.x,oy:pos.y-obj.y};
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if(tool==="select") setSelectedIds(prev=>{const n=new Set(prev);n.has(obj.id)?n.delete(obj.id):n.add(obj.id);return n;});
  }
  function onObjResizePointerDown(e:React.PointerEvent,obj:BoardObject){
    if(!editMode||objectsLocked)return;e.stopPropagation();
    const pos=clientToCanvas(e.clientX,e.clientY);
    resizingObj.current={id:obj.id,startX:pos.x,startY:pos.y,ow:obj.w,oh:obj.h};
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  // ── Shared UI helpers ─────────────────────────────────────────────────────
  const delBtn=(id:string,isObj=true)=>editMode&&!objectsLocked?(
    <button onPointerDown={e=>e.stopPropagation()} onClick={()=>isObj?onObjectsChange(objects.filter(o=>o.id!==id)):onPlacedChange(placed.filter(p=>p.id!==id))}
      data-print="skip"
      style={{position:"absolute",top:-7,right:-7,width:18,height:18,borderRadius:"50%",background:"#ef4444",border:"none",color:"#fff",fontSize:10,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",zIndex:20,lineHeight:1,fontWeight:700}}>✕</button>
  ):null;

  // Resize handle — shared for all resizable objects
  const resizeHandle=(obj:BoardObject)=>editMode&&!objectsLocked?(
    <div onPointerDown={e=>onObjResizePointerDown(e,obj)} data-print="skip"
      style={{position:"absolute",bottom:0,right:0,width:14,height:14,cursor:"se-resize",background:"rgba(255,255,255,0.3)",borderRadius:"2px 0 4px 0",zIndex:20}}/>
  ):null;

  const cursor=tool==="snip"?"crosshair":!editMode?"grab":objectsLocked?"default":
    (tool==="lane"||tool==="text"||tool==="note"||tool==="token"||tool==="ball"||tool==="select")?"crosshair":"grab";
  const ab=(op:ArrangeOp,label:string,title:string)=>(
    <button key={op} title={title} onClick={()=>arrange(op)}
      style={{padding:"3px 7px",background:MID,border:"1px solid #2a3040",borderRadius:5,color:"#e2e8f0",fontSize:11,cursor:"pointer",whiteSpace:"nowrap"}}>{label}</button>
  );
  const sep=(k:string)=><span key={k} style={{width:1,height:16,background:"#2a3040",margin:"0 2px"}}/>;

  return (
    <div style={{width:"100%",height:"100%",display:"flex",flexDirection:"column",background:DARK,overflow:"hidden"}}>

      {/* ── Zoom bar: − slider + % Reset ── */}
      <div style={{display:"flex",alignItems:"center",gap:8,padding:"5px 14px",background:"#161b27",borderBottom:"1px solid #2a3040",flexShrink:0,userSelect:"none"}}>
        <button onClick={()=>setZoom(z=>Math.max(0.15,z-0.1))}
          style={{width:28,height:28,background:MID,border:"1px solid #2a3040",borderRadius:6,color:"#e2e8f0",fontSize:18,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,flexShrink:0}}>−</button>
        <input type="range" min={15} max={200} value={Math.round(zoom*100)}
          onChange={e=>setZoom(+e.target.value/100)}
          style={{flex:1,maxWidth:200,accentColor:MAROON,cursor:"pointer"}}/>
        <button onClick={()=>setZoom(z=>Math.min(3,z+0.1))}
          style={{width:28,height:28,background:MID,border:"1px solid #2a3040",borderRadius:6,color:"#e2e8f0",fontSize:18,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,flexShrink:0}}>+</button>
        <span style={{color:"#64748b",fontSize:11,minWidth:38,textAlign:"center",flexShrink:0}}>{Math.round(zoom*100)}%</span>
        <button onClick={()=>{setZoom(0.7);setPan({x:60,y:60});}}
          style={{padding:"3px 9px",background:MID,border:"1px solid #2a3040",borderRadius:5,color:"#64748b",fontSize:11,cursor:"pointer",flexShrink:0}}>Reset</button>
        <span style={{color:"#2a3040",fontSize:10,flexShrink:0}}>Scroll=pan · Ctrl+scroll=zoom</span>
      </div>

      {/* ── Canvas ── */}
      <div ref={containerRef} style={{flex:1,overflow:"hidden",position:"relative",cursor,userSelect:"none",touchAction:"none"}}
        onPointerDown={onCanvasPointerDown} onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerUp} onPointerCancel={onCanvasPointerUp}
        onDragOver={onCanvasDragOver} onDrop={onCanvasDrop}>

        {/* ── Align / distribute bar (two or more selected) ── */}
        {editMode&&!objectsLocked&&selectedIds.size>=2&&(
          <div onPointerDown={e=>e.stopPropagation()}
            style={{position:"absolute",top:8,left:"50%",transform:"translateX(-50%)",zIndex:60,display:"flex",alignItems:"center",gap:4,flexWrap:"wrap",justifyContent:"center",
              maxWidth:"calc(100% - 24px)",padding:"5px 8px",background:"rgba(22,27,39,0.97)",border:"1px solid #2a3040",borderRadius:8,boxShadow:"0 6px 20px rgba(0,0,0,0.5)"}}>
            <span style={{color:"#64748b",fontSize:10,whiteSpace:"nowrap"}}>{selectedIds.size} selected</span>
            {sep("a")}
            {ab("left","⇤ Left","Align left edges")}{ab("hcenter","⇹ Center","Align centres on a vertical line")}{ab("right","⇥ Right","Align right edges")}
            {sep("b")}
            {ab("top","⤒ Top","Align top edges")}{ab("vcenter","⇳ Middle","Align middles on a horizontal line")}{ab("bottom","⤓ Bottom","Align bottom edges")}
            {sep("c")}
            {ab("hspace","↔ Even","Even spacing left to right (outer two stay)")}{ab("vspace","↕ Even","Even spacing top to bottom (outer two stay)")}
            {sep("d")}
            {ab("row","→ Row","Line up left to right with the gap below")}{ab("column","↓ Column","Stack top to bottom with the gap below")}
            <label title="Gap between items for Row / Column" style={{display:"flex",alignItems:"center",gap:3,color:"#64748b",fontSize:10}}>gap
              <input type="number" min={0} max={400} value={stackGap} onChange={e=>setStackGap(Math.max(0,Math.min(400,+e.target.value||0)))}
                style={{width:44,padding:"2px 4px",background:DARK,border:"1px solid #2a3040",borderRadius:4,color:"#e2e8f0",fontSize:11}}/>
            </label>
            <button onClick={()=>setSelectedIds(new Set())} title="Clear selection"
              style={{padding:"3px 7px",background:"transparent",border:"1px solid #2a3040",borderRadius:5,color:"#64748b",fontSize:11,cursor:"pointer"}}>✕</button>
          </div>
        )}
        {tool==="snip"&&(
          <div style={{position:"absolute",top:8,left:"50%",transform:"translateX(-50%)",zIndex:60,padding:"6px 12px",background:"rgba(180,83,9,0.95)",color:"#fff",borderRadius:8,fontSize:12,fontWeight:600,pointerEvents:"none",whiteSpace:"nowrap"}}>
            ✂ Drag a box around what you want to print
          </div>
        )}
        {editMode&&!objectsLocked&&tool==="select"&&selectedIds.size<2&&(
          <div style={{position:"absolute",top:8,left:"50%",transform:"translateX(-50%)",zIndex:60,padding:"5px 10px",background:"rgba(22,27,39,0.9)",color:"#94a3b8",border:"1px solid #2a3040",borderRadius:8,fontSize:11,pointerEvents:"none",whiteSpace:"nowrap"}}>
            Drag a box or click items to select · Shift+drag adds
          </div>
        )}

        <div ref={canvasRef} style={{position:"absolute",left:pan.x,top:pan.y,width:canvasWidth,height:canvasHeight,
          transform:`scale(${zoom})`,transformOrigin:"0 0"}}>

          {/* Grid dots */}
          {!backgroundUrl&&<div data-print="skip" style={{position:"absolute",inset:0,backgroundImage:"radial-gradient(circle,#2a3040 1px,transparent 1px)",backgroundSize:"40px 40px",zIndex:0}}/>}

          {/* Background image with resize handle */}
          {backgroundUrl&&(
            <div data-print="skip" style={{position:"absolute",left:0,top:0,width:bgSize.w,height:bgSize.h,zIndex:0,overflow:"hidden"}}>
              <img src={backgroundUrl} alt="" style={{width:"100%",height:"100%",objectFit:"fill",display:"block",pointerEvents:"none",userSelect:"none"}}/>
              {editMode&&(
                <>
                  {/* Lock/unlock button */}
                  <button
                    onPointerDown={e=>e.stopPropagation()}
                    onClick={()=>setBgLocked(!bgLocked)}
                    title={bgLocked?"Unlock background size":"Lock background size"}
                    style={{position:"absolute",top:6,right:6,width:28,height:28,background:bgLocked?MAROON:"rgba(0,0,0,0.6)",border:"1px solid rgba(255,255,255,0.3)",borderRadius:6,color:"#fff",fontSize:14,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",zIndex:10}}>
                    {bgLocked?"🔒":"🔓"}
                  </button>
                  {/* Resize handle — only when not locked */}
                  {!bgLocked&&(
                    <div
                      onPointerDown={e=>{
                        e.stopPropagation();
                        const pos=clientToCanvas(e.clientX,e.clientY);
                        resizingBg.current={startX:pos.x,startY:pos.y,ow:bgSize.w,oh:bgSize.h};
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={e=>{
                        if(!resizingBg.current) return;
                        e.stopPropagation();
                        const pos=clientToCanvas(e.clientX,e.clientY);
                        const{startX,startY,ow,oh}=resizingBg.current;
                        setBgSize({w:Math.max(200,ow+(pos.x-startX)),h:Math.max(150,oh+(pos.y-startY))});
                      }}
                      onPointerUp={()=>{resizingBg.current=null;}}
                      style={{position:"absolute",bottom:0,right:0,width:28,height:28,cursor:"se-resize",
                        background:MAROON,borderRadius:"6px 0 0 0",display:"flex",alignItems:"center",
                        justifyContent:"center",color:"#fff",fontSize:14,zIndex:10,userSelect:"none"}}>⤡</div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ── Board Objects ── */}
          {objects.map(obj=>{
            const isSel=selectedIds.has(obj.id);
            const base:React.CSSProperties={position:"absolute",left:obj.x,top:obj.y,width:obj.w,height:obj.h,boxSizing:"border-box",outline:isSel?"2px solid #60a5fa":"none",zIndex:5};

            if(obj.kind==="lane") return(
              <div key={obj.id} style={{...base,background:"rgba(127,22,48,0.1)",border:"2px solid rgba(127,22,48,0.5)",borderRadius:8,cursor:editMode&&!objectsLocked?"move":"default"}}
                onPointerDown={e=>onObjPointerDown(e,obj)} onDoubleClick={()=>editMode&&!objectsLocked&&setEditingObjId(obj.id)}>
                {editingObjId===obj.id
                  ?<input autoFocus defaultValue={obj.title} onBlur={e=>{onObjectsChange(objects.map(o=>o.id===obj.id?{...o,title:e.target.value}:o));setEditingObjId(null);}} onKeyDown={e=>e.key==="Enter"&&e.currentTarget.blur()} style={{width:"100%",background:"transparent",border:"none",outline:"none",color:"#e2e8f0",fontWeight:700,fontSize:13,textAlign:"center",padding:"4px 8px"}}/>
                  :<div style={{color:"#e2e8f0",fontWeight:700,fontSize:13,padding:"4px 8px",textAlign:"center",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{obj.title||"Lane"}</div>
                }
                {delBtn(obj.id)}{resizeHandle(obj)}
              </div>
            );

            if(obj.kind==="text") return(
              <div key={obj.id} data-kind="text" style={{...base,cursor:editMode&&!objectsLocked?"move":"default",zIndex:6,minWidth:40}}
                onPointerDown={e=>onObjPointerDown(e,obj)} onDoubleClick={()=>editMode&&!objectsLocked&&setEditingObjId(obj.id)}>
                {editingObjId===obj.id
                  ?<input autoFocus defaultValue={obj.text} onBlur={e=>{onObjectsChange(objects.map(o=>o.id===obj.id?{...o,text:e.target.value}:o));setEditingObjId(null);}} style={{background:"transparent",border:"none",outline:"none",color:"#fff",fontWeight:700,fontSize:15,padding:0,width:"100%"}}/>
                  :<div style={{color:"#fff",fontWeight:700,fontSize:15,whiteSpace:"nowrap",textShadow:"0 1px 3px rgba(0,0,0,0.9)"}}>{obj.text||"Label"}</div>
                }
                {delBtn(obj.id)}
              </div>
            );

            if(obj.kind==="note") return(
              <div key={obj.id} style={{...base,background:obj.color||"#fef08a",borderRadius:6,padding:6,cursor:editMode&&!objectsLocked?"move":"default",zIndex:6}}
                onPointerDown={e=>onObjPointerDown(e,obj)} onDoubleClick={()=>editMode&&!objectsLocked&&setEditingObjId(obj.id)}>
                {editingObjId===obj.id
                  ?<textarea autoFocus defaultValue={obj.text} onBlur={e=>{onObjectsChange(objects.map(o=>o.id===obj.id?{...o,text:e.target.value}:o));setEditingObjId(null);}} style={{width:"100%",height:"100%",background:"transparent",border:"none",outline:"none",color:"#1a1a1a",fontSize:12,resize:"none",fontFamily:"inherit"}}/>
                  :<div style={{color:"#1a1a1a",fontSize:12,overflow:"hidden",height:"100%",lineHeight:1.4}}>{obj.text||"Note"}</div>
                }
                {delBtn(obj.id)}{resizeHandle(obj)}
              </div>
            );

            if(obj.kind==="token") return(
              <div key={obj.id} style={{...base,borderRadius:"50%",background:obj.tokenColor||MAROON,display:"flex",alignItems:"center",justifyContent:"center",cursor:editMode&&!objectsLocked?"move":"default",boxShadow:"0 2px 8px rgba(0,0,0,0.5)",border:"2.5px solid rgba(255,255,255,0.35)",zIndex:6}}
                onPointerDown={e=>onObjPointerDown(e,obj)} onDoubleClick={()=>editMode&&!objectsLocked&&setEditingObjId(obj.id)}>
                {editingObjId===obj.id
                  ?<input autoFocus defaultValue={obj.tokenLabel} onBlur={e=>{onObjectsChange(objects.map(o=>o.id===obj.id?{...o,tokenLabel:e.target.value}:o));setEditingObjId(null);}} style={{width:"80%",background:"transparent",border:"none",outline:"none",color:"#fff",fontWeight:800,fontSize:Math.max(10,Math.round(obj.w*0.38)),textAlign:"center",padding:0}}/>
                  :<span style={{color:"#fff",fontWeight:800,fontSize:Math.max(10,Math.round(obj.w*0.38)),userSelect:"none",pointerEvents:"none"}}>{obj.tokenLabel||"1"}</span>
                }
                {delBtn(obj.id)}
                {/* Token resize handle at bottom-right */}
                {editMode&&!objectsLocked&&(
                  <div onPointerDown={e=>onObjResizePointerDown(e,obj)} data-print="skip"
                    style={{position:"absolute",bottom:-1,right:-1,width:14,height:14,cursor:"se-resize",background:"rgba(255,255,255,0.4)",borderRadius:"50%",zIndex:20}}/>
                )}
              </div>
            );

            if(obj.kind==="ball") return(
              <div key={obj.id} style={{...base,borderRadius:"50%",overflow:"visible",cursor:editMode&&!objectsLocked?"move":"default",zIndex:6,display:"flex",alignItems:"center",justifyContent:"center",fontSize:Math.round(obj.w*0.82),lineHeight:1}}
                onPointerDown={e=>onObjPointerDown(e,obj)}>
                <span style={{userSelect:"none",pointerEvents:"none"}}>{obj.color||"⚽"}</span>
                {delBtn(obj.id)}
                {/* Ball resize handle */}
                {editMode&&!objectsLocked&&(
                  <div onPointerDown={e=>onObjResizePointerDown(e,obj)} data-print="skip"
                    style={{position:"absolute",bottom:-1,right:-1,width:14,height:14,cursor:"se-resize",background:"rgba(255,255,255,0.4)",borderRadius:"50%",zIndex:20}}/>
                )}
              </div>
            );
            return null;
          })}

          {/* ── Placed Player Cards ── */}
          {placed.map(pp=>{
            const bg  = gradeColor(pp.player.grade);
            const fg  = gradeTextColor(pp.player.grade);
            const w   = pp.w ?? cardSize.w;
            const h   = pp.h ?? cardSize.h;
            const isSel = selectedIds.has(pp.id);

            return (
              <div key={pp.id}
                style={{position:"absolute",left:pp.x,top:pp.y,width:w,
                  height: cardSizeMode==="x-small" ? "auto" : h,
                  minHeight: cardSizeMode==="x-small" ? 36 : h,
                  background:bg,borderRadius:8,
                  overflow: cardSizeMode==="x-small" ? "visible" : "hidden",
                  border:isSel?"2.5px solid #60a5fa":"1.5px solid rgba(255,255,255,0.15)",
                  boxShadow:"0 3px 12px rgba(0,0,0,0.55)",
                  cursor:editMode&&!objectsLocked?"move":"default",
                  userSelect:"none",touchAction:"none",zIndex:10}}
                onPointerDown={e=>onPlayerPointerDown(e,pp)}
                onDoubleClick={()=>onOpenPlayer?.(pp.id)}>

                {/* ── SMALL: name badge only, full name wrapping ── */}
                {cardSizeMode==="x-small" && (
                  <div style={{padding:"6px 8px",display:"flex",alignItems:"center",justifyContent:"center",minHeight:36}}>
                    <span style={{color:fg,fontWeight:700,fontSize:13,textAlign:"center",
                      lineHeight:1.3,wordBreak:"break-word",whiteSpace:"normal",
                      textShadow:"0 1px 2px rgba(0,0,0,0.5)"}}>
                      {pp.player.name}
                    </span>
                  </div>
                )}

                {/* ── MEDIUM: full photo (contain) + full name ── */}
                {(cardSizeMode==="medium" || cardSizeMode==="small") && (
                  <>
                    {/* Photo - objectFit contain so full face/body is visible */}
                    <div style={{width:w,height:h-36,background:"#000",overflow:"hidden",
                      display:"flex",alignItems:"center",justifyContent:"center"}}
                      onClick={e=>{e.stopPropagation();onOpenPlayer?.(pp.id);}}>
                      {pp.player.pictureUrl ? (
                        <img src={pp.player.pictureUrl} alt=""
                          style={{width:"100%",height:"100%",objectFit:"contain",display:"block",pointerEvents:"none"}}
                          onError={e=>{(e.target as HTMLImageElement).style.display="none";}}/>
                      ) : (
                        <span style={{fontSize:40,fontWeight:800,color:fg,opacity:0.3}}>
                          {(pp.player.name||"?")[0].toUpperCase()}
                        </span>
                      )}
                    </div>
                    {/* Name bar - full name, wrapping */}
                    <div style={{width:w,height:36,background:"rgba(0,0,0,0.5)",display:"flex",
                      alignItems:"center",justifyContent:"center",padding:"2px 6px",boxSizing:"border-box"}}>
                      <span style={{color:"#fff",fontWeight:700,fontSize:12,textAlign:"center",
                        lineHeight:1.3,wordBreak:"break-word",whiteSpace:"normal",
                        textShadow:"0 1px 3px rgba(0,0,0,0.9)"}}>
                        {pp.player.name}
                      </span>
                    </div>
                  </>
                )}

                {/* ── LARGE: full photo + name + all data ── */}
                {cardSizeMode==="large" && (
                  <>
                    {/* Photo */}
                    <div style={{width:w,height:h-90,background:"#000",overflow:"hidden",
                      display:"flex",alignItems:"center",justifyContent:"center"}}
                      onClick={e=>{e.stopPropagation();onOpenPlayer?.(pp.id);}}>
                      {pp.player.pictureUrl ? (
                        <img src={pp.player.pictureUrl} alt=""
                          style={{width:"100%",height:"100%",objectFit:"contain",display:"block",pointerEvents:"none"}}
                          onError={e=>{(e.target as HTMLImageElement).style.display="none";}}/>
                      ) : (
                        <span style={{fontSize:50,fontWeight:800,color:fg,opacity:0.3}}>
                          {(pp.player.name||"?")[0].toUpperCase()}
                        </span>
                      )}
                    </div>
                    {/* Name */}
                    <div style={{background:"rgba(0,0,0,0.55)",padding:"4px 6px",textAlign:"center"}}>
                      <span style={{color:"#fff",fontWeight:700,fontSize:12,lineHeight:1.3,
                        wordBreak:"break-word",whiteSpace:"normal"}}>
                        {pp.player.name}
                      </span>
                    </div>
                    {/* Data fields */}
                    <div style={{padding:"4px 6px",display:"flex",flexDirection:"column",gap:2}}>
                      {pp.player.pos1&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                        <span style={{color:"rgba(255,255,255,0.55)",fontSize:9,fontWeight:600}}>POS</span>
                        <span style={{color:fg,fontSize:10,fontWeight:700}}>{pp.player.pos1||pp.player.primary}</span>
                      </div>}
                      {pp.player.grade&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                        <span style={{color:"rgba(255,255,255,0.55)",fontSize:9,fontWeight:600}}>GR</span>
                        <span style={{color:fg,fontSize:10,fontWeight:700}}>{pp.player.grade}</span>
                      </div>}
                      {pp.player.likelihood&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                        <span style={{color:"rgba(255,255,255,0.55)",fontSize:9,fontWeight:600}}>LIKE</span>
                        <span style={{color:"#fbbf24",fontSize:10,fontWeight:700}}>{pp.player.likelihood}</span>
                      </div>}
                      {pp.player.returning&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                        <span style={{color:"rgba(255,255,255,0.55)",fontSize:9,fontWeight:600}}>RET</span>
                        <span style={{color:"#86efac",fontSize:10,fontWeight:700}}>{pp.player.returning}</span>
                      </div>}
                    </div>
                  </>
                )}

                {/* Delete button */}
                {editMode&&!objectsLocked&&(
                  <button onPointerDown={e=>e.stopPropagation()} data-print="skip"
                    onClick={e=>{e.stopPropagation();onPlacedChange(placed.filter(p=>p.id!==pp.id));}}
                    style={{position:"absolute",top:-7,right:-7,width:20,height:20,borderRadius:"50%",
                      background:"#ef4444",border:"2px solid #fff",color:"#fff",fontSize:11,
                      cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",
                      zIndex:20,lineHeight:1,fontWeight:700}}>✕</button>
                )}
                {/* Resize handle */}
                {editMode&&!objectsLocked&&(
                  <div
                    data-print="skip"
                    onPointerDown={e=>{
                      e.stopPropagation();
                      const pos=clientToCanvas(e.clientX,e.clientY);
                      resizingPlayer.current={id:pp.id,startX:pos.x,startY:pos.y,ow:w,oh:h};
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={e=>{
                      if(!resizingPlayer.current||resizingPlayer.current.id!==pp.id) return;
                      e.stopPropagation();
                      const pos=clientToCanvas(e.clientX,e.clientY);
                      const{startX,startY,ow,oh}=resizingPlayer.current;
                      onPlacedChange(placed.map(p=>p.id===pp.id?{...p,w:Math.max(80,ow+(pos.x-startX)),h:Math.max(40,oh+(pos.y-startY))}:p));
                    }}
                    onPointerUp={()=>{resizingPlayer.current=null;}}
                    style={{position:"absolute",bottom:0,right:0,width:14,height:14,
                      cursor:"se-resize",background:MAROON,borderRadius:"3px 0 6px 0",
                      zIndex:20,display:"flex",alignItems:"center",justifyContent:"center",
                      color:"#fff",fontSize:8,userSelect:"none"}}>⤡</div>
                )}
              </div>
            );
          })}

          {/* Drag boxes: select (blue) and print area (amber) */}
          {marquee&&<div data-print="skip" style={{position:"absolute",left:marquee.x,top:marquee.y,width:marquee.w,height:marquee.h,border:"1.5px dashed #60a5fa",background:"rgba(96,165,250,0.12)",zIndex:100,pointerEvents:"none"}}/>}
          {snip&&<div data-print="skip" style={{position:"absolute",left:snip.x,top:snip.y,width:snip.w,height:snip.h,border:"2px dashed #f59e0b",background:"rgba(245,158,11,0.10)",zIndex:100,pointerEvents:"none"}}/>}
        </div>
      </div>
    </div>
  );
}

export { HtmlBoard };
