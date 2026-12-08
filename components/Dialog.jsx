"use client";
import {useEffect,useRef} from "react";

export function Dialog({labelledBy,close,onClose,children,locked=false}) {
  const dialog=useRef(null);
  useEffect(()=>{
    const element=dialog.current;
    const opener=document.activeElement;
    element.showModal();
    return ()=>{
      element.close();
      if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});
    };
  },[]);
  function dismiss(){
    if(locked)return;
    dialog.current.close();
    onClose();
  }
  return <dialog ref={dialog} className="dialog edition-dialog" aria-labelledby={labelledBy}
    onCancel={event=>{event.preventDefault();dismiss();}}>
    <button type="button" aria-label={close} className="close" disabled={locked} onClick={dismiss}>×</button>
    {children}
  </dialog>;
}
