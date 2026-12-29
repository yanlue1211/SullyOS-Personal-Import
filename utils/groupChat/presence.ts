let visible: string | undefined;
export const setVisibleGroup = (id?: string) => {
  visible = id;
};
export const viewingGroup = (id: string) => visible === id;
