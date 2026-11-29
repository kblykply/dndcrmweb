type UserOption = {
  role?: string | null;
  isActive?: boolean;
  salesModeEnabled?: boolean;
};

export function isSalesRepresentative(user: UserOption) {
  return (
    user?.role === "SALES" ||
    (user?.role === "CALLCENTER" && user.salesModeEnabled === true)
  );
}

export function canBeCustomerOwner(user: UserOption) {
  return (
    user?.isActive !== false &&
    (isSalesRepresentative(user) ||
      ["MANAGER", "ADMIN"].includes(user?.role || ""))
  );
}
