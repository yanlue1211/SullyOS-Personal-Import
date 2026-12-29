let visible: string | undefined;
export const setVisibleGroup = (id?: string) => {
  visible = id;
  if(typeof window!=='undefined')window.dispatchEvent(new Event('group-presence-change'));
};
export const viewingGroup = (id: string) => visible === id;
