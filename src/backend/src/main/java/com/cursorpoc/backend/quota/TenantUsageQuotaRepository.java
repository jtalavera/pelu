package com.cursorpoc.backend.quota;

import org.springframework.data.jpa.repository.JpaRepository;

public interface TenantUsageQuotaRepository extends JpaRepository<TenantUsageQuota, Long> {}
